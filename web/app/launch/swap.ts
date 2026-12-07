// A swap on a launch pool through the test router. The router has no minimum-output argument, so the
// price limit is the buyer's protection: the swap stops filling there and the rest is not taken.
import { BaseError, ContractFunctionRevertedError, parseAbi, type Address } from "viem";

export const routerAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings testSettings, bytes hookData) payable returns (int256)",
  // the pool manager wraps whatever a hook reverts with
  "error WrappedError(address target, bytes4 selector, bytes reason, bytes details)",
]);

const RULE_DENIED = "0x409d270e"; // RuleDenied(uint8,uint24,uint8)

export function ruleDenied(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
  if (!(reverted instanceof ContractFunctionRevertedError)) return false;
  return String(reverted.data?.args?.[2] ?? "").startsWith(RULE_DENIED);
}

const MIN_SQRT_PRICE = BigInt("4295128739");
const MAX_SQRT_PRICE = BigInt("1461446703485210103287273052203988822378723970342");
const SCALE = BigInt(1_000_000);

/** `tolerance` is how far the pool price may move against the trader, 0.05 = 5%. */
export function priceLimit(sqrtPrice: bigint, zeroForOne: boolean, tolerance: number): bigint {
  const factor = BigInt(Math.round(Math.sqrt(zeroForOne ? 1 - tolerance : 1 + tolerance) * Number(SCALE)));
  const limit = (sqrtPrice * factor) / SCALE;
  const lowest = MIN_SQRT_PRICE + BigInt(1);
  const highest = MAX_SQRT_PRICE - BigInt(1);
  return limit < lowest ? lowest : limit > highest ? highest : limit;
}

export function swapArgs(token: Address, quote: Address, hook: Address, buy: boolean, amount: bigint, sqrtPrice: bigint) {
  const quoteIs0 = BigInt(quote) < BigInt(token);
  const zeroForOne = buy === quoteIs0;
  return {
    zeroForOne,
    args: [
      { currency0: quoteIs0 ? quote : token, currency1: quoteIs0 ? token : quote, fee: 0, tickSpacing: 60, hooks: hook },
      { zeroForOne, amountSpecified: -amount, sqrtPriceLimitX96: priceLimit(sqrtPrice, zeroForOne, 0.05) },
      { takeClaims: false, settleUsingBurn: false },
      "0x",
    ] as const,
  };
}

/** The router returns amount0 in the high 128 bits and amount1 in the low, both signed. */
export function deltas(delta: bigint) {
  return { amount0: delta >> BigInt(128), amount1: BigInt.asIntN(128, delta) };
}
