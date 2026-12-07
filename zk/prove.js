import { existsSync } from "node:fs";
import * as snarkjs from "snarkjs";
import { asset } from "./release.js";
import { witnessInput } from "./auction.js";

const out = new URL("./out/", import.meta.url).pathname;

// proof of an auction, as the arguments of OpeningAuction.settle
export async function prove(auction) {
  // a local build wins; without one the published testnet key is downloaded and checked
  const wasm = `${out}auction_js/auction.wasm`, zkey = `${out}auction.zkey`;
  if (!existsSync(wasm)) await asset("auction.wasm", wasm);
  if (!existsSync(zkey)) await asset("auction.zkey", zkey);
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(witnessInput(auction), wasm, zkey);
  const [a, b, c, p] = JSON.parse(`[${await snarkjs.groth16.exportSolidityCallData(proof, publicSignals)}]`);
  return { a, b, c, result: p[0] };
}
