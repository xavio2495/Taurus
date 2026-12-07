// Is the deployed ClearingVerifier the one these netlists imply?   node verify-build.js [verifier address]
// Reads the clearing and funding netlists from the testnet processor, turns those bytes into the circuit,
// checks that the published proving key belongs to exactly that circuit, rebuilds the Solidity verifier
// from the key and compares it with the code on chain (compiler metadata aside).
// "match" means the same circuit: the verifier accepts proofs of it under this key. Phase 1 of the key is a
// public multi-party ceremony; phase 2 had a single contributor, which is acceptable for testnet only.
// Needs `npm ci` here. Env: RPC, CIRCOM (default: circom 2.2.2 downloaded for Linux x64), ZKEY, PTAU (local copies).
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import solc from "solc";
import * as snarkjs from "snarkjs";
import { createPublicClient, http, parseAbi } from "viem";
import { circomSource } from "./auction.js";
import { asset, download, digest, powersOfTau } from "./release.js";

const dir = new URL("./out/verify/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const deployed = JSON.parse(readFileSync(new URL("../contracts/deployments/1952.json", import.meta.url)));
const verifier = process.argv[2] ?? deployed.ClearingVerifier;
const client = createPublicClient({ transport: http(process.env.RPC ?? "https://testrpc.xlayer.tech") });
const abi = parseAbi([
  "function netlist(uint256) view returns (bytes)",
  "function circuitInfo(uint256) view returns (uint32, uint32, uint32, uint32)",
]);

async function netlist(name, id) {
  const read = (functionName) => client.readContract({ address: deployed.Processor, abi, functionName, args: [BigInt(id)] });
  const [hex, [nIn, nOut]] = await Promise.all([read("netlist"), read("circuitInfo")]);
  const bytes = Buffer.from(hex.slice(2), "hex");
  writeFileSync(`${dir}${name}.netlist.bin`, bytes);
  console.log(`${name} netlist: circuit #${id}, ${bytes.length} bytes, sha256 ${await digest(`${dir}${name}.netlist.bin`)}`);
  return { bytes, nIn, nOut };
}
const nets = { funding: await netlist("funding", deployed.fundingCircuitId), clearing: await netlist("clearing", deployed.clearingCircuitId) };
writeFileSync(`${dir}auction.circom`, circomSource(nets));

let circom = process.env.CIRCOM;
if (!circom) {
  circom = await download("https://github.com/iden3/circom/releases/download/v2.2.2/circom-linux-amd64", `${dir}circom`, "f3d8d1fdbc123779b80e210c909ee941d7a1e130c70365524646b48b8b0fe9d5");
  chmodSync(circom, 0o755);
}
const lib = new URL("./node_modules", import.meta.url).pathname;
execFileSync(circom, [`${dir}auction.circom`, "--r1cs", "--O1", "-l", lib, "-o", dir], { stdio: "ignore" });

const zkey = await asset("auction.zkey", process.env.ZKEY ?? `${dir}auction.zkey`);
const ptau = await powersOfTau(process.env.PTAU ?? `${dir}pot16.ptau`);
// the log lines name the phase 2 contributions and the beacon recorded in the key
const log = { debug() {}, info: (m) => /contribution|Beacon|^\s*[0-9a-f]{8} /i.test(m) && console.log(m), warn: console.warn, error: console.error };
// read into memory: given paths, snarkjs leaves file handles open and Node warns about it
const [r1cs, tau, key] = [`${dir}auction.r1cs`, ptau, zkey].map((f) => new Uint8Array(readFileSync(f)));
if (!(await snarkjs.zKey.verifyFromR1cs(r1cs, tau, key, log))) {
  console.log("NO MATCH: the proving key was not made for the circuit these netlists give");
  process.exit(1);
}
console.log("proving key matches the circuit");

const template = readFileSync(new URL("./node_modules/snarkjs/templates/verifier_groth16.sol.ejs", import.meta.url), "utf8");
const source = (await snarkjs.zKey.exportSolidityVerifier(key, { groth16: template })).replace("contract Groth16Verifier", "contract ClearingVerifier");
// the settings in contracts/foundry.toml
const output = JSON.parse(solc.compile(JSON.stringify({
  language: "Solidity",
  sources: { "ClearingVerifier.sol": { content: source } },
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", outputSelection: { "*": { "*": ["evm.deployedBytecode.object"] } } },
})));
const built = output.contracts["ClearingVerifier.sol"].ClearingVerifier.evm.deployedBytecode.object;
const onChain = ((await client.getCode({ address: verifier })) ?? "0x").slice(2);
// the last two bytes give the length of the metadata that precedes them
const code = (hex) => hex.slice(0, hex.length - 2 * (parseInt(hex.slice(-4), 16) + 2));
const match = onChain.length > 0 && code(built) === code(onChain);
console.log(`${match ? "match" : "NO MATCH"}: verifier at ${verifier}, ${onChain.length / 2} bytes`);
process.exit(match ? 0 : 1);
