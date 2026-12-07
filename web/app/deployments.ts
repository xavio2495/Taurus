import infra from "../../contracts/deployments/1952.json";

export const CHAIN_ID: number = 1952; // X Layer testnet
export const EXPLORER = "https://web3.okx.com/explorer/x-layer-testnet/address/";
export const ADDRESSES = infra;

const circuit = (id: number) => `${infra.Processor} circuit #${id}`;

// null = not deployed
export const CONTRACTS: [name: string, role: string, address: string | null][] = [
  ["LaunchFactory", "creates the token and its pool, holds the liquidity position", null],
  ["LaunchToken", "fixed-supply ERC-20", null],
  ["RuleHook", "runs the rule on every swap", null],
  ["OpeningAuction", "the demo auction: sealed bids, settlement, claims", infra.OpeningAuction],
  ["ClearingVerifier", "checks the clearing proof", infra.ClearingVerifier],
  ["LaunchBond", "bond on the card's claims", null],
  ["Circuit processor", "our testnet stand-in for TapeOut", infra.Processor],
  ["Honest rule netlist", "example rule, taped out", circuit(infra.honestCircuitId)],
  ["Trap rule netlist", "example rule, taped out", circuit(infra.trapCircuitId)],
  ["Clearing netlist", "taped out", circuit(infra.clearingCircuitId)],
  ["Funding netlist", "taped out", circuit(infra.fundingCircuitId)],
  ["Message relay", "our testnet stand-in for the TapeSend hub", infra.RelayHub],
  ["Test stablecoin", "anyone can mint it; it has no value", infra.TestUSDT0],
  ["Uniswap v4 PoolManager", "our deployment of the unmodified contracts", infra.PoolManager],
  ["Uniswap v4 PositionManager", "liquidity positions", infra.PositionManager],
  ["Uniswap v4 StateView", "pool reads", infra.StateView],
  ["Uniswap v4 PoolSwapTest", "test router", infra.PoolSwapTest],
  ["PoseidonT5", "hash library the auction uses to check reveals", infra.PoseidonT5],
  ["Permit2", "already on testnet", infra.Permit2],
];
