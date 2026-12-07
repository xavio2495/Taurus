// Chosen at build time: NEXT_PUBLIC_CHAIN_ID=196 (mainnet or a fork of it) or 1952 (testnet, default).
export const CHAIN_ID = process.env.NEXT_PUBLIC_CHAIN_ID === "196" ? 196 : 1952;
export const CHAIN_NAME = CHAIN_ID === 196 ? "X Layer mainnet (or a fork of it)" : "X Layer testnet";

// null = not deployed
export const CONTRACTS: [name: string, role: string, address: string | null][] = [
  ["LaunchFactory", "creates the token and its pool, holds the liquidity position", null],
  ["LaunchToken", "fixed-supply ERC-20", null],
  ["RuleHook", "runs the rule on every swap", null],
  ["Rule netlist", "taped-out rule circuit", null],
  ["OpeningAuction", "sealed bids, settlement, claims", null],
  ["Clearing netlist", "taped-out clearing circuit", null],
  ["ClearingVerifier", "checks the clearing proof", null],
  ["LaunchBond", "bond on the card's claims", null],
  ["Uniswap v4 PoolManager", "third-party pool contract", CHAIN_ID === 196 ? "0x360e68faccca8ca495c1b759fd9eee466db9fb32" : null],
];
