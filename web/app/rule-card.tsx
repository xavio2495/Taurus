"use client";

import { useEffect, useState } from "react";
import { check } from "../../circuits/checker/check.js";
import { card } from "../../circuits/checker/card.js";

type Result = { r: ReturnType<typeof check>; sha: string; ms: number } | { error: string };

async function run(hex: string): Promise<Result> {
  const bytes = Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const sha = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const t = performance.now();
  const r = check(bytes);
  return { r, sha, ms: Math.round(performance.now() - t) };
}

export function RuleCard({ title, hex }: { title: string; hex: string }) {
  const [result, setResult] = useState<Result>();

  useEffect(() => {
    // deferred so the page paints before the check blocks the thread
    const id = setTimeout(() => run(hex).then(setResult, (e) => setResult({ error: String(e) })));
    return () => clearTimeout(id);
  }, [hex]);

  return (
    <article className="rounded-lg border border-foreground/20 p-4" aria-live="polite">
      <h3 className="font-semibold">{title}</h3>
      {!result ? (
        <p className="mt-2">Checking every input in your browser…</p>
      ) : "error" in result ? (
        <p className="mt-2 text-red-700 dark:text-red-400">Not checked: {result.error}</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {card(result.r).map((l) => (
              <li key={l.text} className={l.ok ? "text-green-800 dark:text-green-400" : "text-red-700 dark:text-red-400"}>
                <strong>{l.ok ? "Proved" : "Warning"}:</strong> {l.text}
                {l.counterexample && <span className="block break-words font-mono text-sm">e.g. {l.counterexample}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            Checked {result.r.cases.toLocaleString("en-US")} cases ({result.r.states.length} reachable states, every input)
            in {result.ms} ms. Rule: {result.r.nand} NAND, {result.r.latches} LATCH.
          </p>
          <p className="mt-1 break-all font-mono text-xs opacity-70">netlist sha256 {result.sha}</p>
        </>
      )}
    </article>
  );
}
