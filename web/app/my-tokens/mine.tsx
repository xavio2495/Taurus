"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, parseAbi, type Address } from "viem";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CLAIMS } from "../../../circuits/checker/card.js";
import { fetchBonds } from "../../../circuits/checker/chain.js";
import { contractsCanChange, warningsOf } from "../badge";
import { CHECK_RPCS, client, tokenAbi } from "../chain";
import { LAUNCH } from "../deployments";
import { amount, span } from "../format";
import { current, useLaunches, type Launch, type Now } from "../launches";
import { connect, send, within } from "../launch/wallet";
import { readMetadata, type Metadata } from "../metadata";
import { Stamp } from "../stamp";
import { ticker } from "../text";
import { TokenImage } from "../token-image";
import { Ring } from "../ui";
import { ConnectGate, Empty, Panel } from "@/components/blocks";
import { useNow } from "../wallet/now";
import { Details } from "./details";

const bondAbi = parseAbi(["function release(uint256 claimId)", "function window() view returns (uint256)"]);
const bondContract = LAUNCH.LaunchBond as Address;

type Bond = Awaited<ReturnType<typeof fetchBonds>>[number] & { money: string };

async function readBonds(id: number): Promise<Bond[]> {
  const found = await fetchBonds(CHECK_RPCS, bondContract, id);
  return Promise.all(
    found.map(async (b) => {
      if (BigInt(b.currency) === BigInt(0)) return { ...b, money: `${formatUnits(b.amount, 18)} OKB` };
      const read = { address: b.currency as Address, abi: tokenAbi };
      const [symbol, decimals] = await Promise.all([
        client.readContract({ ...read, functionName: "symbol" }),
        client.readContract({ ...read, functionName: "decimals" }),
      ]);
      return { ...b, money: `${formatUnits(b.amount, decimals)} ${ticker(symbol)}` };
    }),
  );
}

export function MyTokens() {
  return <ConnectGate why="Connect your wallet to see the tokens you launched.">{(account) => <List key={account} account={account} />}</ConnectGate>;
}

function List({ account }: { account: Address }) {
  const list = useLaunches();
  if (list === "error") return <p role="alert" className="text-warn">Could not read testnet. Reload to try again.</p>;
  if (!list) return <Skeleton className="h-64" />;
  const mine = list.filter((l) => l.launcher.toLowerCase() === account.toLowerCase());
  if (!mine.length)
    return (
      <Panel className="max-w-md">
        <Empty action={<Link href="/new" className={buttonVariants()}>Create a token</Link>}>You have not launched a token with this wallet.</Empty>
      </Panel>
    );
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {mine.map((l) => (
        <li key={l.id} className="min-w-0">
          <Panel><Mine launch={l} /></Panel>
        </li>
      ))}
    </ul>
  );
}

function Mine({ launch }: { launch: Launch }) {
  const [warnings, setWarnings] = useState<number | null>();
  const [canChange, setCanChange] = useState<boolean | null>();
  const [price, setPrice] = useState<Now | null>();
  const [meta, setMeta] = useState<Metadata | null>();
  const [bonds, setBonds] = useState<Bond[] | "error">();
  const [length, setLength] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const now = useNow();

  const refresh = useCallback(() => {
    within(readBonds(launch.id)).then(setBonds, () => setBonds("error"));
  }, [launch.id]);
  useEffect(() => {
    warningsOf(launch.id, launch.netlistHash).then(setWarnings);
    contractsCanChange().then(setCanChange);
    current(launch).then(setPrice, () => setPrice(null));
    readMetadata(launch.id).then(setMeta);
    client.readContract({ address: bondContract, abi: bondAbi, functionName: "window" }).then((w) => setLength(Number(w)), () => {});
    refresh();
  }, [launch, refresh]);

  async function release(claimId: number) {
    setBusy(true);
    setError("");
    try {
      await send(await connect(), { address: bondContract, abi: bondAbi, functionName: "release", args: [BigInt(claimId)] });
      refresh();
    } catch (e) {
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-3">
        <TokenImage src={meta?.image} token={launch.token} symbol={launch.symbol} className="size-16" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold"><bdi>{launch.name}</bdi></h2>
          <p className="text-sm text-muted-foreground"><bdi>{launch.symbol}</bdi></p>
          <Stamp warnings={warnings} canChange={canChange} />
        </div>
      </div>
      <p className="text-sm tabular-nums">
        <span className="text-muted-foreground">Market cap </span>
        <span className="font-semibold">{price === undefined ? "…" : price ? `${amount(price.marketCap)} ${launch.quoteSymbol}` : "Not trading yet"}</span>
      </p>
      <p className="flex gap-4 text-sm">
        <Link className="underline" href={`/token?id=${launch.id}`}>Details</Link>
        <Link className="underline" href={`/trade?id=${launch.id}`}>Trade</Link>
      </p>

      <section aria-label="Bonds" className="space-y-2 border-t pt-3 text-sm">
        <h3 className="font-semibold">Bonds</h3>
        {!bonds && <p className="text-muted-foreground">Reading the bonds…</p>}
        {bonds === "error" && <p className="text-warn">Could not read the bonds.</p>}
        {Array.isArray(bonds) && !bonds.length && <p className="text-muted-foreground">No claim bonded.</p>}
        {Array.isArray(bonds) && bonds.map((b) => {
          const left = Math.max(0, b.end - now);
          return (
            <div key={b.id} className="flex items-center gap-3">
              {/* what is left of the window: full when the bond is posted, gone when it can be released */}
              <Ring value={b.closed ? 0 : left} max={length} size={32}
                label={b.closed ? "Closed" : left ? `${span(left)} of the window left` : "Window over"} />
              <div className="min-w-0 flex-1">
                <p><strong className="tabular-nums">{b.money}</strong> on “{CLAIMS[b.kind as keyof typeof CLAIMS](b.param)}”</p>
                <p className="text-muted-foreground">{b.closed ? "Taken or returned." : left ? `Refutable for ${span(left)} more.` : "The window is over."}</p>
              </div>
              {!b.closed && !left && now > 0 && <Button size="sm" disabled={busy} onClick={() => release(b.id)}>Release</Button>}
            </div>
          );
        })}
        {error && <p role="alert" className="break-words text-warn">{error}</p>}
      </section>

      {meta === null && <Details launchId={launch.id} saved={setMeta} />}
    </div>
  );
}
