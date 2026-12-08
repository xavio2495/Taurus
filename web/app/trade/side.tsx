"use client";

// The right column: which token, its price, what the rule check found, and the figures.
import Link from "next/link";
import type { ReactNode } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { CopyAddress, Crumbs, VerifiedOnChain } from "@/components/blocks";
import { buttonVariants } from "@/components/ui/button";
import { card } from "../../../circuits/checker/card.js";
import type { check } from "../../../circuits/checker/check.js";
import { EXPLORER } from "../deployments";
import type { Launch } from "../launches";
import type { Metadata } from "../metadata";
import { TokenImage } from "../token-image";
import { Hint } from "../ui";

const SOURCE = "https://github.com/xavio2495/Taurus/blob/main/contracts/src/LaunchToken.sol";
type Rule = ReturnType<typeof check>;

export function Side({ launch, meta, price, change, rule, warned, canChange, details }: {
  launch: Launch; meta: Metadata | null; price: string; change: { text: string; tone: string };
  rule: Rule | "error" | undefined; warned: string[]; canChange: boolean | null | undefined;
  details: [label: string, value: ReactNode, hint: string][];
}) {
  const lines = rule && rule !== "error" ? card(rule) : [];
  const warnings = lines.filter((l) => !l.ok).length;
  const checked = rule !== undefined && canChange !== undefined;
  const good = checked && rule !== "error" && !warned.length;
  const value = (label: string, text: string, tone = "") => (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`truncate text-lg font-semibold tabular-nums ${tone}`}>{text}</p>
    </div>
  );

  return (
    <div className="space-y-3">
      <Crumbs items={[["Tokens", "/"], [launch.symbol]]} />
      <header className="flex items-center gap-3">
        <TokenImage src={meta?.image} token={launch.token} symbol={launch.symbol} className="size-12 rounded-full" first />
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold"><bdi>{launch.name}</bdi> <bdi className="font-normal text-muted-foreground">{launch.symbol}</bdi></h1>
          <CopyAddress address={launch.token} label="token address" />
        </div>
      </header>
      <div className="grid grid-cols-2 gap-2">
        {value(`Price, ${launch.quoteSymbol}`, price)}
        {value("24h change", change.text, change.tone)}
      </div>

      <section aria-label="Rule check" className={`space-y-2 rounded-lg p-3 ${good ? "bg-proved/10" : checked ? "bg-warn/10" : "bg-muted"}`}>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          {good ? <CircleCheck aria-hidden="true" className="size-4 text-proved" /> : <CircleAlert aria-hidden="true" className={`size-4 ${checked ? "text-warn" : ""}`} />}
          Rule check
        </h2>
        <p className="text-sm">
          {!checked ? "Checking every input in your browser…" : rule === "error" ? "The rule could not be checked."
            : good ? `All ${lines.length} lines proved.` : `${warned.length} warning${warned.length > 1 ? "s" : ""}:`}
        </p>
        {checked && rule !== "error" && warned.length > 0 && (
          <ul className="list-disc pl-4 text-sm text-warn">{warned.map((l) => <li key={l}>{l}</li>)}</ul>
        )}
        {rule && rule !== "error" && <VerifiedOnChain launchId={launch.id} r={rule} />}
        <Link href={`/token?id=${launch.id}`} className="text-xs underline" aria-label={
          !rule ? "Audit: checking the rule" : rule === "error" ? "Audit: the rule could not be checked" : `Audit: ${warnings} warnings, details`
        }>Every line and the bonds</Link>
      </section>

      <dl className="space-y-1.5 text-sm">
        {details.map(([label, text, hint]) => (
          <div key={label} className="flex items-center justify-between gap-2">
            <dt className="flex items-center gap-1 text-muted-foreground">{label} <Hint label={`About ${label}`}>{hint}</Hint></dt>
            <dd className="truncate font-medium tabular-nums">{text}</dd>
          </div>
        ))}
      </dl>

      {meta?.description && (
        <div className="text-sm">
          <p className="text-xs text-muted-foreground">From the creator, not checked by anyone:</p>
          <p className="line-clamp-4 break-words whitespace-pre-line">{meta.description}</p>
          <p className="flex flex-wrap gap-x-3">
            {meta.links.map((l) => <a key={l.url} className="underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.domain}</a>)}
          </p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <a className={buttonVariants({ variant: "outline" })} href={EXPLORER + launch.token} target="_blank" rel="noopener noreferrer">Explorer</a>
        <a className={buttonVariants({ variant: "outline" })} href={SOURCE} target="_blank" rel="noopener noreferrer">Source</a>
      </div>
    </div>
  );
}
