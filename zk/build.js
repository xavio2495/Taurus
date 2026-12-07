// netlists -> circom -> R1CS -> Groth16 keys -> Solidity verifier, all under out/.
// Needs the circom compiler (CIRCOM, default "circom") and a powers-of-tau file (PTAU) of at least 2^17.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import * as snarkjs from "snarkjs";
import { netlists, circomSource } from "./auction.js";

const { CIRCOM = "circom", PTAU } = process.env;
if (!PTAU) throw new Error("set PTAU to a powers-of-tau file");
const dir = new URL("./out/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });

const nets = netlists();
for (const [name, net] of Object.entries(nets)) writeFileSync(`${dir}${name}.netlist.bin`, net.bytes);
writeFileSync(`${dir}auction.circom`, circomSource(nets));
const lib = new URL("./node_modules", import.meta.url).pathname;
console.log(execFileSync(CIRCOM, [`${dir}auction.circom`, "--r1cs", "--wasm", "--O1", "-l", lib, "-o", dir]).toString());

// ZKEY keeps one proving key across builds (a deployed verifier only accepts proofs made with its own key)
const zkey = process.env.ZKEY ?? `${dir}auction.zkey`;
if (process.env.ZKEY && existsSync(zkey)) {
  if (!(await snarkjs.zKey.verifyFromR1cs(`${dir}auction.r1cs`, PTAU, zkey))) throw new Error("ZKEY was made for another circuit");
} else {
  const t = Date.now();
  await snarkjs.zKey.newZKey(`${dir}auction.r1cs`, PTAU, `${dir}auction_0.zkey`);
  // shortcut: one local contribution, so whoever ran this could forge proofs; run a multi-party ceremony before mainnet
  await snarkjs.zKey.contribute(`${dir}auction_0.zkey`, zkey, "dev", randomBytes(64).toString("hex"));
  rmSync(`${dir}auction_0.zkey`);
  console.log(`setup ${(Date.now() - t) / 1000}s`);
}
if (zkey !== `${dir}auction.zkey`) copyFileSync(zkey, `${dir}auction.zkey`);

writeFileSync(`${dir}vk.json`, JSON.stringify(await snarkjs.zKey.exportVerificationKey(`${dir}auction.zkey`)));
const groth16 = readFileSync(new URL("./node_modules/snarkjs/templates/verifier_groth16.sol.ejs", import.meta.url), "utf8");
const sol = await snarkjs.zKey.exportSolidityVerifier(`${dir}auction.zkey`, { groth16 });
const generated = new URL("../contracts/src/generated/", import.meta.url).pathname;
mkdirSync(generated, { recursive: true });
writeFileSync(`${generated}ClearingVerifier.sol`, sol.replace("contract Groth16Verifier", "contract ClearingVerifier"));
process.exit(0);
