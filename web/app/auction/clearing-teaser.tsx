"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EXAMPLE, PRICE_BITS, clear, orderAfter, type Bid } from "./teaser.ts";

const QUERY = "(prefers-reduced-motion: reduce)";
const useReducedMotion = () =>
  useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(QUERY);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(QUERY).matches,
    () => true,
  );

export type TeaserData = { bids: Bid[]; reserve: number; supply: number };

/** Steps 0..12 reveal a price bit each; the last step fills the supply. */
export default function ClearingTeaser({ data: real, price, lots }: {
  data?: TeaserData; price: (ticks: number) => string; lots: (lots: number) => string;
}) {
  const data = real ?? EXAMPLE;
  const reduced = useReducedMotion();
  const last = PRICE_BITS + 1;
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [result] = useState(() => clear(data.bids, data.reserve, data.supply));

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setStep((s) => Math.min(last, s + 1));
      if (step + 1 >= last) setPlaying(false);
    }, 700);
    return () => clearTimeout(timer);
  }, [playing, step, last]);

  const seen = Math.min(step, PRICE_BITS);
  const done = step === last;
  const why = (b: Bid) => (!b.funded ? "deposit too small" : b.price < data.reserve ? "below the lowest price" : "");

  return (
    <div>
      <p className="text-sm">
        {!real ? <Badge variant="outline">Example bids</Badge> : <Badge variant="outline">This auction&apos;s revealed bids</Badge>}{" "}
        Prices are read from the highest bit down; bids that still look equal keep their commit order. The result is
        computed by the clearing netlist itself ({result.nand.toLocaleString("en-US")} NAND gates).
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {/* nothing moves by itself for someone who asked for less motion */}
        {!reduced && (
          <Button size="sm" onClick={() => { if (done) setStep(0); setPlaying(!playing); }}>{playing ? "Pause" : done ? "Play again" : "Play"}</Button>
        )}
        <Button size="sm" variant="outline" disabled={done} onClick={() => { setPlaying(false); setStep(step + 1); }}>Next step</Button>
        <Button size="sm" variant="outline" onClick={() => { setPlaying(false); setStep(done ? 0 : last); }}>{done ? "Start over" : "Show the result"}</Button>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {done ? "Supply filled from the top." : step === 0 ? "No bits read yet." : `Bit ${step} of ${PRICE_BITS} read.`}
        </span>
      </div>
      <Table className="mt-2 tabular-nums">
        <TableHeader>
          <TableRow><TableHead>Bid</TableHead><TableHead>Price, in bits</TableHead><TableHead>Wants</TableHead><TableHead>Gets</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {orderAfter(data.bids, seen).map((i) => {
            const b = data.bids[i];
            const bits = b.price.toString(2).padStart(PRICE_BITS, "0");
            return (
              <TableRow key={i}>
                <TableCell>#{i}</TableCell>
                <TableCell className="font-mono whitespace-nowrap">
                  <span aria-hidden="true">{bits.slice(0, seen)}<span className="text-muted-foreground">{"·".repeat(PRICE_BITS - seen)}</span></span>
                  <span className="sr-only">{seen === PRICE_BITS ? price(b.price) : "not fully read"}</span>
                  {seen === PRICE_BITS && <span className="block font-sans text-xs text-muted-foreground">{price(b.price)}</span>}
                </TableCell>
                <TableCell>{lots(b.qty)}</TableCell>
                <TableCell className={!done ? "" : result.lots[i] ? "text-proved" : why(b) ? "text-warn" : "text-muted-foreground"}>
                  {!done ? "…" : result.lots[i] ? lots(result.lots[i]) : why(b) || "nothing"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {done && (
        <p className="mt-2 font-semibold">
          {result.price ? `Everyone who gets something pays ${price(result.price)}: the price of the lowest bid served.` : "Nothing sells."}
        </p>
      )}
    </div>
  );
}
