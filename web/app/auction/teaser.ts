// What the clearing teaser shows. The result comes from evaluating the clearing netlist itself; the animation
// only reveals the prices from the top bit down, which is the order the netlist's comparators arrive at.
import { fromBits, runVectors, toBits } from "../../../circuits/lib/index.js";
import { clearing } from "../../../circuits/clearing/clearing.js";

export const PRICE_BITS = 12;
const N = 16, QTY_BITS = 8;

export type Bid = { price: number; qty: number; funded: boolean };

let netlist: ReturnType<typeof clearing> | undefined;

/** Price in ticks and lots per bid, as the netlist computes them. */
export function clear(bids: Bid[], reserve: number, supply: number) {
  netlist ??= clearing({ n: N, w: PRICE_BITS, q: QTY_BITS, funding: false });
  const slots = Array.from({ length: N }, (_, i) => bids[i] ?? { price: 0, qty: 0, funded: false });
  const input = [
    ...slots.flatMap((b) => [...toBits(b.price, PRICE_BITS), ...toBits(b.qty, QTY_BITS), b.funded ? 1 : 0]),
    ...toBits(reserve, PRICE_BITS), ...toBits(supply, QTY_BITS + 4),
  ];
  const [out] = runVectors(netlist, [input]).out;
  return {
    price: fromBits(out.slice(0, PRICE_BITS)),
    lots: bids.map((_, i) => fromBits(out.slice(PRICE_BITS + i * QTY_BITS, PRICE_BITS + (i + 1) * QTY_BITS))),
    nand: netlist.nand,
  };
}

/** Bid indexes ordered by the top `seen` price bits, highest first; equal so far keeps commit order. */
export const orderAfter = (bids: Bid[], seen: number) =>
  bids.map((_, i) => i).sort((a, b) => (bids[b].price >> (PRICE_BITS - seen)) - (bids[a].price >> (PRICE_BITS - seen)) || a - b);

// shown when an auction's bids are not all public
export const EXAMPLE = {
  reserve: 100,
  supply: 300,
  bids: [
    { price: 600, qty: 120, funded: true }, { price: 900, qty: 100, funded: true }, { price: 90, qty: 80, funded: true },
    { price: 700, qty: 150, funded: true }, { price: 620, qty: 60, funded: true }, { price: 1500, qty: 200, funded: false },
  ] as Bid[],
};
