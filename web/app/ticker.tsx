"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { client } from "./chain";
import { amount, short } from "./format";
import { useLaunches } from "./launches";
import { fill } from "./stats";
import { useTape } from "./tape";
import { inText } from "./text";

const senders = new Map<string, string>();

/** A strip of the latest trades on every token. */
export function Ticker() {
  const launches = useLaunches();
  const { swaps, clock } = useTape();
  const [, setNamed] = useState(0);

  const pools = new Map(Array.isArray(launches) ? launches.map((l) => [l.poolId, l]) : []);
  const latest = clock ? swaps.filter((s) => pools.has(s.pool as `0x${string}`)).slice(-12).reverse() : [];
  const unnamed = latest.filter((s) => !senders.has(s.tx)).map((s) => s.tx).join();

  // the pool only knows the router, so the trader is the transaction's sender
  useEffect(() => {
    if (!unnamed) return;
    Promise.all(unnamed.split(",").map((tx) => client.getTransaction({ hash: tx as `0x${string}` }).then((t) => senders.set(tx, t.from), () => {})))
      .then(() => setNamed((n) => n + 1));
  }, [unnamed]);

  const items = latest.map((s) => {
    const launch = pools.get(s.pool as `0x${string}`)!;
    const f = fill(s, launch, clock!);
    return (
      <li key={`${s.tx}${s.block}`} className="shrink-0">
        <Link href={`/trade?id=${launch.id}`} className={`block rounded-full border px-3 py-1 ${f.buy ? "text-proved" : "text-warn"} hover:bg-muted`}>
          {senders.has(s.tx) ? short(senders.get(s.tx)!) : "Someone"} {f.buy ? "bought" : "sold"} {amount(f.tokens)} <bdi>{inText(launch.symbol)}</bdi> for{" "}
          {amount(f.quote)} {launch.quoteSymbol}
        </Link>
      </li>
    );
  });

  return (
    <div className="ticker h-8 overflow-hidden text-xs" aria-label="Recent trades">
      {items.length ? (
        // two copies, so the loop has no gap; the second is for the eye only
        <div className="ticker-track flex w-max">
          <ul className="flex gap-2 pr-2 whitespace-nowrap">{items}</ul>
          <ul className="flex gap-2 pr-2 whitespace-nowrap" aria-hidden="true" inert>{items}</ul>
        </div>
      ) : (
        <p className="py-1.5 text-muted-foreground">Recent trades show here.</p>
      )}
    </div>
  );
}
