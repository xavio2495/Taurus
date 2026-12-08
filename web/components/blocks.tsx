"use client";

// Pieces every page of the dashboard is made of.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Info, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { check } from "../../circuits/checker/check.js";
import { verifyOnChain } from "../../circuits/checker/onchain.js";
import { CHECK_RPCS } from "@/app/chain";
import { ADDRESSES, LAUNCH } from "@/app/deployments";
import { percent, short } from "@/app/format";
import { connect, useAccount, useOnChain, within } from "@/app/launch/wallet";

/** A rounded card with a soft border. */
export function Panel({ title, action, className = "", children }: { title?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`min-w-0 rounded-xl border bg-card p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && <h2 className="flex items-center gap-2 text-sm font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** "Tokens › AURA": every entry but the last is a link. */
export function Crumbs({ items }: { items: [label: string, href?: string][] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {items.map(([label, href], i) => (
        <span key={label} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden="true">›</span>}
          {href ? <Link className="hover:text-foreground" href={href}>{label}</Link> : <bdi aria-current="page" className="text-foreground">{label}</bdi>}
        </span>
      ))}
    </nav>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {hint && <span title={hint}><Info aria-hidden="true" className="size-3.5" /><span className="sr-only">{hint}</span></span>}
      </dt>
      <dd className="truncate text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** A change as a pill: green up, red down, quiet when level or unknown. */
export function ChangePill({ value }: { value: number | null | undefined }) {
  const up = (value ?? 0) > 5e-5;
  const down = (value ?? 0) < -5e-5;
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${up ? "bg-proved/12 text-proved" : down ? "bg-warn/12 text-warn" : "bg-muted text-muted-foreground"}`}>
      {value === null || value === undefined || Number.isNaN(value) ? "—" : percent(value)}
    </span>
  );
}

export function CopyAddress({ address, label = "address" }: { address: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="inline-flex min-h-6 items-center gap-1 rounded-md px-1 text-xs text-muted-foreground tabular-nums hover:text-foreground"
      onClick={(e) => {
        e.preventDefault();
        navigator.clipboard.writeText(address).then(() => setCopied(true), () => {});
      }}>
      {short(address)} {copied ? <Check aria-hidden="true" className="size-3" /> : <Copy aria-hidden="true" className="size-3" />}
      <span className="sr-only">, copy {label}</span>
    </button>
  );
}

export function Segmented<T extends string | number>({ label, options, value, onChange }: {
  label: string; options: (readonly [string, T])[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map(([text, v]) => (
        <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={`rounded-md px-3 py-1 text-xs font-medium ${value === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center text-sm text-muted-foreground">
      <p>{children}</p>
      {action}
    </div>
  );
}

/** The children only once a wallet is connected; until then, the step that connects it. */
export function ConnectGate({ children, why = "Connect a wallet to continue." }: { children: (account: `0x${string}`) => ReactNode; why?: string }) {
  const account = useAccount();
  const onChain = useOnChain();
  const [error, setError] = useState("");
  if (account && onChain) return <>{children(account)}</>;
  return (
    <Panel className="max-w-md">
      <Empty action={<Button size="lg" onClick={() => { setError(""); connect().catch((e: Error) => setError(e.message.split("\n")[0])); }}>{account ? "Switch to X Layer testnet" : "Connect wallet"}</Button>}>
        {why}
      </Empty>
      {error && <p role="alert" className="text-center text-sm text-warn">{error}</p>}
    </Panel>
  );
}

/** The chain asked the same claims: said only when its answers agree with the browser's. */
export function VerifiedOnChain({ launchId, r }: { launchId: number; r: ReturnType<typeof check> }) {
  const [found, setFound] = useState<{ calls: number; agrees: boolean } | "error">();
  useEffect(() => {
    within(verifyOnChain(CHECK_RPCS, { factory: LAUNCH.LaunchFactory, forAll: ADDRESSES.ForAll }, launchId, r), 60_000).then(setFound, () => setFound("error"));
  }, [launchId, r]);
  const text = !found ? "Asking the chain…"
    : found === "error" ? "Not checked on chain"
    : found.agrees ? `Also verified on chain: ${found.calls} free calls`
    : "Warning: the chain and your browser disagree about this rule.";
  const bad = typeof found === "object" && !found.agrees;
  return (
    <span role={bad ? "alert" : undefined} className={`flex items-center gap-1 text-xs ${bad ? "text-warn" : typeof found === "object" ? "text-proved" : "text-muted-foreground"}`}>
      <Server aria-hidden="true" className="size-4" /> {text}
    </span>
  );
}
