// Proofs for the contract tests (contracts/test/generated/auction.json). Needs `npm run build` first.
import { mkdirSync, writeFileSync } from "node:fs";
import * as snarkjs from "snarkjs";
import { N, witnessInput, commitment } from "./auction.js";

const out = new URL("./out/", import.meta.url).pathname;

export async function prove(auction) {
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    witnessInput(auction), `${out}auction_js/auction.wasm`, `${out}auction.zkey`);
  const [a, b, c, p] = JSON.parse(`[${await snarkjs.groth16.exportSolidityCallData(proof, publicSignals)}]`);
  return { a, b, c, result: p[0] };
}

const reserve = 100, supply = 550;
// 16 bids; deposits are in ticks. Bid 0 is one tick short, bids 3-5 tie at the margin.
const bids = Array.from({ length: N }, (_, i) => {
  const price = [900, 800, 700, 500, 500, 500, 400, 300, 200, 150, 120, 110, 105, 50, 2000, 100][i];
  const qty = 90 + i;
  return { price, qty, salt: String(10n ** 40n + BigInt(i)), bidder: 0x1000 + i, deposit: price * qty - (i === 0 ? 1 : 0) };
});
// in the fallback, bids 1 and 14 are never revealed
const revealedOnly = bids.map((b, i) => (i === 1 || i === 14 ? { ...b, excluded: true } : b));

const columns = (key) => bids.map((b) => b[key]);
const fixture = {
  reserve, supply,
  price: columns("price"), qty: columns("qty"), salt: columns("salt"), bidder: columns("bidder"), deposit: columns("deposit"),
  commitment: bids.map((b) => String(commitment(b))),
  sealedProof: await prove({ bids, reserve, supply }),
  openProof: await prove({ bids: revealedOnly, reserve, supply }),
};
const dir = new URL("../contracts/test/generated/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}auction.json`, JSON.stringify(fixture));
process.exit(0);
