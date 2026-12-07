"use client";

import { useEffect, useState } from "react";
import { hexToBytes, type Address } from "viem";
import { check } from "../../circuits/checker/check.js";
import { card } from "../../circuits/checker/card.js";
import { client, processorAbi } from "./chain";
import { ADDRESSES } from "./deployments";

type Source = "match" | "differs" | "unread";
type Result = { r: ReturnType<typeof check>; sha: string; ms: number; source: Source } | { error: string };

const SOURCES: Record<Source, string> = {
  match: "Netlist bytes match chain. The checks ran on the bytes read from the testnet processor.",
  differs: "Warning: the netlist on chain differs from this page's copy. The checks ran on the chain's bytes.",
  unread: "Could not read the chain. The checks ran on the copy built into this page.",
};

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

async function run(hex: string, circuit: number): Promise<Result> {
  const local = hexToBytes(`0x${hex}`) as Uint8Array<ArrayBuffer>;
  const chain = await client
    .readContract({
      address: ADDRESSES.Processor as Address,
      abi: processorAbi,
      functionName: "netlist",
      args: [BigInt(circuit)],
    })
    .then((h) => hexToBytes(h) as Uint8Array<ArrayBuffer>, () => null);
  const bytes = chain ?? local;
  const sha = await sha256(bytes);
  const source = !chain ? "unread" : sha === (await sha256(local)) ? "match" : "differs";
  const t = performance.now();
  const r = check(bytes);
  return { r, sha, ms: Math.round(performance.now() - t), source };
}

export function RuleCard({ title, hex, circuit }: { title: string; hex: string; circuit: number }) {
  const [result, setResult] = useState<Result>();

  useEffect(() => {
    // deferred so the page paints before the check blocks the thread
    const id = setTimeout(() => run(hex, circuit).then(setResult, (e) => setResult({ error: String(e) })));
    return () => clearTimeout(id);
  }, [hex, circuit]);

  return (
    <article className="border p-4" aria-live="polite">
      <h3 className="font-semibold">{title}</h3>
      {!result ? (
        <p className="mt-2">Reading the netlist and checking every input in your browser…</p>
      ) : "error" in result ? (
        <p className="mt-2 text-warn">Not checked: {result.error}</p>
      ) : (
        <>
          <p className={`mt-2 text-sm ${result.source === "differs" ? "text-warn" : ""}`}>
            {SOURCES[result.source]} Circuit #{circuit}.
          </p>
          <Lines r={result.r} sha={result.sha} ms={result.ms} />
        </>
      )}
    </article>
  );
}

export function Lines({ r, sha, ms }: { r: ReturnType<typeof check>; sha: string; ms?: number }) {
  return (
    <>
      <ul className="mt-3 space-y-2">
        {card(r).map((l) => (
          <li key={l.text}>
            <span className={`font-semibold ${l.ok ? "text-proved" : "text-warn"}`}>{l.ok ? "Proved:" : "Warning:"}</span> {l.text}
            {l.counterexample && (
              <details className="text-sm text-muted-foreground">
                <summary className="cursor-pointer">Details</summary>
                <span className="block break-words font-mono">e.g. {l.counterexample}</span>
              </details>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        Checked {r.cases.toLocaleString("en-US")} cases ({r.states.length} reachable states, every input)
        {ms !== undefined && ` in ${ms} ms`}. Rule: {r.nand} NAND, {r.latches} LATCH.
      </p>
      <p className="mt-1 break-all font-mono text-xs opacity-70">netlist sha256 {sha}</p>
    </>
  );
}
