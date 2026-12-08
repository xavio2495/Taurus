"use client";

// The right column: which token, its price, what the rule check found, and the figures.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { parseAbi, type Address } from "viem";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { CopyAddress, Crumbs, VerifiedOnChain } from "@/components/blocks";
import { buttonVariants } from "@/components/ui/button";
import { card } from "../../../circuits/checker/card.js";
import type { check } from "../../../circuits/checker/check.js";
import { client, factoryAbi } from "../chain";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { firstSentence, short } from "../format";
import type { Launch } from "../launches";
import type { Metadata } from "../metadata";
import { TokenImage } from "../token-image";

const SOURCE = "https://github.com/xavio2495/Taurus/blob/main/contracts/src/LaunchToken.sol";
type Rule = ReturnType<typeof check>;

const bondAbi = parseAbi(["function claimsOf(uint256) view returns (uint256[])"]);

function Row({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="flex items-center gap-1 text-muted-foreground">
        {label}
        {hint && <span title={hint}><Info aria-hidden="true" className="size-3.5" /><span className="sr-only">{hint}</span></span>}
      </dt>
      <dd className="min-w-0 truncate font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/** What the token is made of, from the factory's record and the bond contract. */
function TokenInfo({ launch, openedAt }: { launch: Launch; openedAt: number | undefined }) {
  const [found, setFound] = useState<{ circuit: number; bonds: number }>();
  useEffect(() => {
    Promise.all([
      client.readContract({ address: LAUNCH.LaunchFactory as Address, abi: factoryAbi, functionName: "getLaunch", args: [BigInt(launch.id)] }),
      client.readContract({ address: LAUNCH.LaunchBond as Address, abi: bondAbi, functionName: "claimsOf", args: [BigInt(launch.id)] }),
    ]).then(([record, claims]) => setFound({ circuit: Number(record.circuitId), bonds: claims.length }), () => {});
  }, [launch.id]);
  // a preset only by its circuit number: the name is ours, the rule card says what the circuit does
  const preset = ADDRESSES.rulePresets.find((p) => p.circuitId === found?.circuit)?.name;

  return (
    <section aria-label="Token info" className="space-y-1.5">
      <h2 className="text-sm font-semibold">Token info</h2>
      <dl className="space-y-1.5 text-sm">
        <Row label="Contract" value={<CopyAddress address={launch.token} label="contract address" />} />
        <Row label="Creator" value={<a className="underline" href={EXPLORER + launch.launcher} target="_blank" rel="noopener noreferrer">{short(launch.launcher)}</a>} />
        <Row label="Rule" value={!found ? "…" : preset ?? "Custom"} />
        <Row label="Circuit" value={found ? `#${found.circuit}` : "…"} />
        <Row label="Chain" value="X Layer testnet" />
        <Row label="Bonds" value={found ? found.bonds : "…"} />
        <Row label="Opened" value={openedAt ? new Date(openedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Not open"} />
      </dl>
    </section>
  );
}

// the first sentence, with the rest one click away
function Words({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const lead = firstSentence(text);
  // a text with no sentence end can still be too long for the column
  const more = lead !== text.trim() || lead.length > 160;
  return (
    <>
      <p className={`break-words ${all ? "whitespace-pre-line" : "line-clamp-4"}`}><bdi>{all ? text : lead}</bdi></p>
      {more && (
        <button type="button" className="min-h-6 text-xs text-link underline" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Less" : "More"}
        </button>
      )}
    </>
  );
}

export function Side({ launch, meta, price, change, rule, warned, canChange, details, openedAt }: {
  openedAt: number | undefined;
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
        {details.map(([label, text, hint]) => <Row key={label} label={label} value={text} hint={hint} />)}
      </dl>

      {meta?.description && (
        <div className="text-sm">
          <p className="text-xs text-muted-foreground">In the creator&apos;s own words:</p>
          <Words text={meta.description} />
          <p className="flex flex-wrap gap-x-3">
            {meta.links.map((l) => <a key={l.url} className="underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.domain}</a>)}
          </p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {/* filled, so they read as buttons in both themes */}
        <a className={buttonVariants({ variant: "secondary" })} href={EXPLORER + launch.token} target="_blank" rel="noopener noreferrer">Explorer</a>
        <a className={buttonVariants({ variant: "secondary" })} href={SOURCE} target="_blank" rel="noopener noreferrer">Source</a>
      </div>

      <TokenInfo launch={launch} openedAt={openedAt} />
    </div>
  );
}
