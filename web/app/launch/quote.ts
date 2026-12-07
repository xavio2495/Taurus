// A quote is what a swap would do right now, read without signing anything. The trade that follows uses the
// quote's own price limit, and is refused if the price has meanwhile moved more than the tolerance.
import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";
import { client } from "../chain";
import { ADDRESSES } from "../deployments";
import { deltas, routerAbi, swapArgs } from "./swap";

export const TOLERANCE = 0.05;
const NATIVE = "0x0000000000000000000000000000000000000000";
const router = ADDRESSES.PoolSwapTest as Address;
const stateViewAbi = parseAbi(["function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)"]);
const MAX = "0x" + "f".repeat(64) as Hex;

// both token kinds used here (solmate ERC-20) keep allowances in storage slot 4
const allowanceSlot = (owner: Address, spender: Address) => {
  const inner = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [owner, BigInt(4)]));
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [spender, inner]));
};

export type Order = { token: Address; quote: Address; hook: Address; poolId: Hex; buy: boolean; amount: bigint; from: Address };

export async function readPrice(poolId: Hex) {
  const [sqrtPrice] = await client.readContract({ address: ADDRESSES.StateView as Address, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] });
  return sqrtPrice;
}

/** The swap with its limit set from `limitFrom`, simulated now, pretending the approval is already in place. */
export async function simulate(order: Order, limitFrom: bigint) {
  const { args, zeroForOne } = swapArgs(order.token, order.quote, order.hook, order.buy, order.amount, limitFrom);
  const pay = order.buy ? order.quote : order.token;
  const { result } = await client.simulateContract({
    address: router, abi: routerAbi, functionName: "swap", args, account: order.from,
    value: pay === NATIVE ? order.amount : BigInt(0),
    stateOverride: pay === NATIVE ? undefined : [{ address: pay, stateDiff: [{ slot: allowanceSlot(order.from, router), value: MAX }] }],
  });
  const d = deltas(result);
  const [paid, got] = zeroForOne ? [-d.amount0, d.amount1] : [-d.amount1, d.amount0];
  return { args, pay, paid, got };
}

/** True when the new figures give less per unit paid than the shown ones by more than the tolerance. */
export const worse = (shown: { paid: bigint; got: bigint }, now: { paid: bigint; got: bigint }) =>
  now.got * shown.paid * BigInt(1000) < shown.got * now.paid * BigInt(Math.round((1 - TOLERANCE) * 1000));
