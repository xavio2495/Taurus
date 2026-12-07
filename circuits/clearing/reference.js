// Brute-force clearing, written independently of the netlist.
export function referenceClearing({ bids, reserve, supply }) {
  const alloc = bids.map(() => 0);
  const ranked = bids
    .map((b, i) => ({ ...b, i }))
    .filter((b) => b.funded && b.price >= reserve)
    .sort((a, b) => b.price - a.price || a.i - b.i);
  let left = supply, price = 0;
  for (const b of ranked) {
    const got = Math.min(b.qty, left);
    if (got > 0) { alloc[b.i] = got; price = b.price; left -= got; }
  }
  return { price, alloc };
}
