import * as snarkjs from "snarkjs";
import { witnessInput } from "./auction.js";

const out = new URL("./out/", import.meta.url).pathname;

// proof of an auction, as the arguments of OpeningAuction.settle
export async function prove(auction) {
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    witnessInput(auction), `${out}auction_js/auction.wasm`, `${out}auction.zkey`);
  const [a, b, c, p] = JSON.parse(`[${await snarkjs.groth16.exportSolidityCallData(proof, publicSignals)}]`);
  return { a, b, c, result: p[0] };
}
