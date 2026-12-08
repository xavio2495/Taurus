"use client";

// Under the chart: who holds the token, what the connected wallet traded here, and what it says it is.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import type { Launch } from "../launches";
import type { History } from "../launch/history";
import { provider } from "../launch/wallet";
import { readMetadata, type Metadata } from "../metadata";
import { timeOf, type Clock } from "../stats";
import { inText } from "../text";

const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

export function Below({ launch, history, clock }: { launch: Launch; history: History | undefined; clock: Clock | undefined }) {
  const [meta, setMeta] = useState<Metadata | null>(null);
  const [account, setAccount] = useState("");

  useEffect(() => {
    readMetadata(launch.id).then(setMeta);
  }, [launch.id]);
  // a wallet the site may already see; nothing is asked for here
  useEffect(() => {
    const read = () =>
      provider()?.request({ method: "eth_accounts" }).then((list) => setAccount((list[0] ?? "").toLowerCase()), () => {});
    read();
    const timer = setInterval(read, 5000);
    return () => clearInterval(timer);
  }, []);

  const labels: Record<string, string> = {
    [ADDRESSES.PoolManager.toLowerCase()]: "Liquidity pool",
    [LAUNCH.LaunchFactory.toLowerCase()]: "Launch factory",
    [launch.auction.toLowerCase()]: "Auction",
  };
  const holders = Object.entries(history?.balances ?? {})
    .map(([address, value]) => ({ address, tokens: Number(value) / 1e18 }))
    .filter((h) => h.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const total = holders.reduce((sum, h) => sum + h.tokens, 0);
  const mine = account ? (history?.trades ?? []).filter((t) => t.trader.toLowerCase() === account).reverse() : [];
  const empty = (text: string) => <p className="py-4 text-sm text-muted-foreground">{text}</p>;

  return (
    <section aria-label="Holders, your trades and about" className="border p-2">
      <Tabs defaultValue="holders">
        <TabsList>
          <TabsTrigger value="holders">Holders</TabsTrigger>
          <TabsTrigger value="mine">Your trades</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>
        <TabsContent value="holders">
          {!holders.length ? empty(history ? "No holders yet." : "Counting…") : (
            <Table className="tabular-nums">
              <TableHeader><TableRow><TableHead>Address</TableHead><TableHead className="text-right">Share</TableHead></TableRow></TableHeader>
              <TableBody>
                {holders.slice(0, 8).map((h) => (
                  <TableRow key={h.address}>
                    <TableCell>
                      <a className="underline" href={EXPLORER + h.address} target="_blank" rel="noopener noreferrer">{labels[h.address] ?? short(h.address)}</a>
                      {h.address === launch.launcher.toLowerCase() && " (creator)"}
                    </TableCell>
                    <TableCell className="text-right">{h.tokens / total < 0.0001 ? "<0.01%" : percent(h.tokens / total).replace("+", "")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="mine">
          {!account ? empty("Connect a wallet to see your trades here.") : !mine.length ? empty("You have not traded this token.") : (
            <Table className="tabular-nums">
              <TableHeader>
                <TableRow>
                  <TableHead>Side</TableHead><TableHead className="text-right">{inText(launch.symbol)}</TableHead>
                  <TableHead className="text-right">{launch.quoteSymbol}</TableHead><TableHead className="text-right">Age</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mine.map((t, i) => (
                  <TableRow key={`${t.tx}${i}`}>
                    <TableCell>
                      <a className={`underline ${t.buy ? "!text-proved" : "!text-warn"}`} href={TX + t.tx} target="_blank" rel="noopener noreferrer">{t.buy ? "Buy" : "Sell"}</a>
                    </TableCell>
                    <TableCell className="text-right">{amount(t.tokens)}</TableCell>
                    <TableCell className="text-right">{amount(t.quote)}</TableCell>
                    <TableCell className="text-right">{clock ? span(clock.headTime - timeOf(t.block, clock)) : "…"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="about">
          <div className="space-y-2 py-2 text-sm">
            <p className="break-words whitespace-pre-line">{meta?.description || "The creator gave no description."}</p>
            <p className="flex flex-wrap gap-x-3">
              {meta?.links.map((l) => (
                <a key={l.url} className="underline" href={l.url} target="_blank" rel="noopener noreferrer nofollow">{l.domain}</a>
              ))}
              <a className="underline" href={EXPLORER + launch.token} target="_blank" rel="noopener noreferrer">Token {short(launch.token)}</a>
              <Link className="underline" href={`/token?id=${launch.id}`}>Audit and bonds</Link>
            </p>
            <p className="text-xs text-muted-foreground">Description and links are the creator&apos;s, not checked by anyone.</p>
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}
