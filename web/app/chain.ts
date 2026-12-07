import { createPublicClient, defineChain, http, parseAbi } from "viem";

export const RPC = process.env.NEXT_PUBLIC_RPC ?? "https://testrpc.xlayer.tech";
// the checks read through two independent nodes and stop if they disagree
// A node given at build time does not replace the second one, except a local one used by the tests.
const local = /\/\/(127\.0\.0\.1|localhost)[:/]/.test(RPC);
export const CHECK_RPCS = local || RPC.includes(",") ? RPC : `${RPC},https://xlayer-testnet.drpc.org`;
const chain = defineChain({
  id: 1952,
  name: "X Layer testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});
// reads made together travel as one Multicall3 call; the public testnet RPC refuses batches of more than 10
export const client = createPublicClient({ chain, batch: { multicall: true }, transport: http(RPC, { batch: { batchSize: 10 }, retryCount: 2 }) });
export const processorAbi = parseAbi([
  "function netlist(uint256) view returns (bytes)",
  "function circuitInfo(uint256) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates)",
]);

export const factoryAbi = parseAbi([
  "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
  "function count() view returns (uint256)",
  "function getLaunch(uint256) view returns (Launch)",
]);
export const tokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);
