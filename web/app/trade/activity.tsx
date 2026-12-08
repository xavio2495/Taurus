"use client";

import { ChangePill } from "@/components/blocks";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { amount, percent, short, span } from "../format";
import type { Launch } from "../launches";
import type { History, Trade } from "../launch/history";
import { useAccount } from "../launch/wallet";
import { timeOf, type Clock } from "../stats";
import { inText } from "../text";

const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

/** Trades, holders and the connected wallet's own trades. */
export function Activity({ launch, history, clock, empty }: {
  launch: Launch; history: History | undefined; clock: Clock | undefined; empty: string;
}) {
  const account = useAccount()?.toLowerCase();

  const trades = history?.trades ?? [];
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
  const none = (text: string) => <p className="py-4 text-sm text-muted-foreground">{text}</p>;

  // each row's change is against the trade before it
  const rows = (list: Trade[]) => (
    <Table className="tabular-nums">
      <TableHeader>
        <TableRow>
          <TableHead>Price</TableHead><TableHead className="text-right">{inText(launch.symbol)}</TableHead>
          <TableHead className="text-right">Change</TableHead><TableHead className="text-right">Age</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.slice(-40).reverse().map((t) => {
          const before = trades[trades.indexOf(t) - 1];
          return (
            <TableRow key={`${t.tx}${trades.indexOf(t)}`}>
              <TableCell>
                <a className={t.buy ? "text-proved" : "text-warn"} href={TX + t.tx} target="_blank" rel="noopener noreferrer"
                  title={`${t.buy ? "Buy" : "Sell"} by ${t.trader ? short(t.trader) : "unknown"}`}>
                  <span className="sr-only">{t.buy ? "Buy at " : "Sell at "}</span>{amount(t.price)}
                </a>
              </TableCell>
              <TableCell className="text-right">{amount(t.tokens)}</TableCell>
              <TableCell className="text-right"><ChangePill value={before ? t.price / before.price - 1 : 0} /></TableCell>
              <TableCell className="text-right text-muted-foreground">{clock ? span(clock.headTime - timeOf(t.block, clock)) : "…"}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );

  return (
    <Tabs defaultValue="trades">
      <TabsList>
        <TabsTrigger value="trades">Trades</TabsTrigger>
        <TabsTrigger value="holders">Holders</TabsTrigger>
        <TabsTrigger value="mine">Yours</TabsTrigger>
      </TabsList>
      <div className="max-h-96 overflow-y-auto">
        <TabsContent value="trades">{trades.length ? rows(trades) : none(empty)}</TabsContent>
        <TabsContent value="holders">
          {!holders.length ? none(history ? "No holders yet." : empty) : (
            <Table className="tabular-nums">
              <TableHeader><TableRow><TableHead>Address</TableHead><TableHead className="text-right">Share</TableHead></TableRow></TableHeader>
              <TableBody>
                {holders.slice(0, 10).map((h) => (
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
          {!account ? none("Connect a wallet to see your trades here.")
            : trades.some((t) => t.trader.toLowerCase() === account) ? rows(trades.filter((t) => t.trader.toLowerCase() === account))
            : none("You have not traded this token.")}
        </TabsContent>
      </div>
    </Tabs>
  );
}
