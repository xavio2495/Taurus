/**
 * Which rule an auction sells under: null only for the standalone demo, which has none. A list read earlier can
 * miss an auction made since, so it is read once more before giving up; an auction still not in it throws.
 */
export async function ruleOf<L extends { id: number; auction: string }>(
  auction: string, demo: string, launches: (fresh?: boolean) => Promise<L[]>,
): Promise<L | null> {
  const wanted = auction.toLowerCase();
  if (wanted === demo.toLowerCase()) return null;
  for (const fresh of [false, true]) {
    const found = (await launches(fresh)).find((l) => l.auction.toLowerCase() === wanted);
    if (found) return found;
  }
  throw new Error("this auction is not in the factory's list");
}
