import { createPublicClient, http, parseAbi } from "viem";

const RPC = process.env.NEXT_PUBLIC_RPC ?? "https://testrpc.xlayer.tech";
// the public testnet RPC refuses batches of more than 10 calls
export const client = createPublicClient({ transport: http(RPC, { batch: { batchSize: 10 }, retryCount: 2 }) });
export const processorAbi = parseAbi([
  "function netlist(uint256) view returns (bytes)",
  "function circuitInfo(uint256) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates)",
]);
