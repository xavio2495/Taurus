// Proofs for the contract tests (contracts/test/generated/auction.json). Needs `npm run build` first.
import { mkdirSync, writeFileSync } from "node:fs";
import { N, commitment } from "./auction.js";
import { prove } from "./prove.js";

const reserve = 100, supply = 550;
// 16 bids; deposits are in ticks. Bid 0 is one tick short, bids 3-5 tie at the margin.
const bids = Array.from({ length: N }, (_, i) => {
  const price = [900, 800, 700, 500, 500, 500, 400, 300, 200, 150, 120, 110, 105, 50, 2000, 100][i];
  const qty = 90 + i;
  return { price, qty, salt: String(10n ** 40n + BigInt(i)), bidder: 0x1000 + i, deposit: price * qty - (i === 0 ? 1 : 0) };
});
// in the fallback, bids 1 and 14 are never revealed, and the invalid bids 0 and 13 cannot be
const revealedOnly = bids.map((b, i) => ([0, 1, 13, 14].includes(i) ? { ...b, excluded: true } : b));
// every slot taken by a bid one tick under the reserve
const squat = bids.map((_, i) => ({ price: reserve - 1, qty: 1, salt: String(i + 1), bidder: 0x2000 + i, deposit: 100 }));

const columns = (key) => bids.map((b) => b[key]);
const fixture = {
  reserve, supply,
  price: columns("price"), qty: columns("qty"), salt: columns("salt"), bidder: columns("bidder"), deposit: columns("deposit"),
  commitment: bids.map((b) => String(commitment(b))),
  squatCommitment: squat.map((b) => String(commitment(b))),
  squatProof: await prove({ bids: squat, reserve, supply }),
  sealedProof: await prove({ bids, reserve, supply }),
  openProof: await prove({ bids: revealedOnly, reserve, supply }),
  // nothing revealed at all: needs no secrets, so anyone can make it
  emptyProof: await prove({ bids: [], reserve, supply }),
};
const dir = new URL("../contracts/test/generated/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}auction.json`, JSON.stringify(fixture));
process.exit(0);
