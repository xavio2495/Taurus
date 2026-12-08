"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { client, tokenAbi } from "../chain";
import { ADDRESSES, EXPLORER, X402 } from "../deployments";
import { amount, span } from "../format";
import { current, useLaunches, type Launch } from "../launches";
import { fill, timeOf } from "../stats";
import { useTape } from "../tape";
import { inText } from "../text";
import { ConnectGate, CopyAddress, Panel, Stat } from "@/components/blocks";

const FAUCET = "https://web3.okx.com/xlayer/faucet";
const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const API = "https://taurus-check-api-msko3cnatq-el.a.run.app";

export function Wallet() {
  return (
    <>
      <ConnectGate why="Connect your wallet to see your balances and trades.">{(account) => <Holdings key={account} account={account} />}</ConnectGate>
      <Agents />
    </>
  );
}

type Held = { launch: Launch; tokens: number; value: number | null };

function Holdings({ account }: { account: Address }) {
  const list = useLaunches();
  const [money, setMoney] = useState<[string, string][]>();
  const [held, setHeld] = useState<Held[]>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const balance = (address: string) => client.readContract({ address: address as Address, abi: tokenAbi, functionName: "balanceOf", args: [account] });
    Promise.all([client.getBalance({ address: account }), balance(ADDRESSES.TestUSDT0), balance(X402.PaymentToken)]).then(
      ([okb, usdt, pay]) => setMoney([
        ["OKB", amount(Number(formatUnits(okb, 18)))],
        ["Test USDT0", amount(Number(formatUnits(usdt, 6)))],
        ["Payment token", amount(Number(formatUnits(pay, 6)))],
      ]),
      () => setError(true),
    );
  }, [account]);

  useEffect(() => {
    if (!Array.isArray(list)) return;
    Promise.all(
      list.map(async (launch): Promise<Held | null> => {
        const units = await client.readContract({ address: launch.token, abi: tokenAbi, functionName: "balanceOf", args: [account] });
        if (units === BigInt(0)) return null;
        const tokens = Number(formatUnits(units, 18));
        const now = await current(launch).catch(() => null);
        return { launch, tokens, value: now ? tokens * now.price : null };
      }),
    ).then((all) => setHeld(all.filter((h): h is Held => h !== null)), () => setError(true));
  }, [list, account]);

  if (error || list === "error") return <p role="alert" className="text-warn">Could not read testnet. Reload to try again.</p>;
  return (
    <div className="space-y-6">
      <Panel title="Balances" action={<span className="flex items-center gap-2 text-xs"><CopyAddress address={account} /><a className="underline" href={EXPLORER + account} target="_blank" rel="noopener noreferrer">Explorer</a></span>}>
        <dl className="grid grid-cols-3 gap-4">
          {(money ?? [["OKB", "…"], ["Test USDT0", "…"], ["Payment token", "…"]]).map(([label, value]) => <Stat key={label} label={label} value={value} />)}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">Testnet money has no value.</p>
        <a className={buttonVariants({ variant: "outline", className: "mt-2" })} href={FAUCET} target="_blank" rel="noopener noreferrer">Get testnet OKB</a>
      </Panel>

      <section aria-label="Tokens held">
        <h2 className="mb-2 text-lg font-semibold">Tokens held</h2>
        {!held ? <Skeleton className="h-24" /> : !held.length ? (
          <p className="text-muted-foreground">No tokens from Taurus launches.</p>
        ) : (
          <Table className="tabular-nums">
            <TableHeader><TableRow><TableHead>Token</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Value now</TableHead></TableRow></TableHeader>
            <TableBody>
              {held.map((h) => (
                <TableRow key={h.launch.id}>
                  <TableCell><Link className="underline" href={`/trade?id=${h.launch.id}`}><bdi>{h.launch.name}</bdi></Link> <bdi className="text-muted-foreground">{h.launch.symbol}</bdi></TableCell>
                  <TableCell className="text-right">{amount(h.tokens)}</TableCell>
                  <TableCell className="text-right">{h.value === null ? "Not trading yet" : `${amount(h.value)} ${h.launch.quoteSymbol}`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
      <Trades account={account} list={Array.isArray(list) ? list : []} />
    </div>
  );
}

const senders = new Map<string, string>();

// the pool only knows the router, so a trade is this wallet's if it sent the transaction
function Trades({ account, list }: { account: Address; list: Launch[] }) {
  const { swaps, clock, complete } = useTape();
  const [known, setKnown] = useState(0);
  const pools = new Map(list.map((l) => [l.poolId as string, l]));
  const ours = swaps.filter((s) => pools.has(s.pool));
  const unknown = ours.filter((s) => !senders.has(s.tx)).slice(-50).map((s) => s.tx).join();

  useEffect(() => {
    if (!unknown) return;
    Promise.all(unknown.split(",").map((tx) => client.getTransaction({ hash: tx as `0x${string}` }).then((t) => senders.set(tx, t.from.toLowerCase()), () => {})))
      .then(() => setKnown((n) => n + 1));
  }, [unknown]);

  const mine = ours.filter((s) => senders.get(s.tx) === account.toLowerCase()).slice(-20).reverse();
  return (
    <section aria-label="Recent trades" data-read={known}>
      <h2 className="mb-2 text-lg font-semibold">Recent trades</h2>
      {!mine.length ? (
        <p className="text-muted-foreground">{complete ? "No trades from this wallet in the last 24 hours." : "Reading the last day of trades…"}</p>
      ) : (
        <ul className="space-y-1 text-sm tabular-nums">
          {mine.map((s) => {
            const launch = pools.get(s.pool)!;
            const f = fill(s, launch, clock!);
            return (
              <li key={`${s.tx}${s.block}`} className="flex flex-wrap justify-between gap-2">
                <a className="underline" href={TX + s.tx} target="_blank" rel="noopener noreferrer">
                  {f.buy ? "Bought" : "Sold"} {amount(f.tokens)} {inText(launch.symbol)}
                </a>
                <span>{amount(f.quote)} {launch.quoteSymbol}, {span(clock!.headTime - timeOf(s.block, clock!))} ago</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Agents() {
  const code = "mt-1 overflow-x-auto rounded-lg bg-muted p-3 text-xs";
  return (
    <Panel title="For agents" className="mt-4" action={<Link className="text-xs underline" href="/agents">More</Link>}>
      <p className="text-sm">Check a token before buying it, from the repository:</p>
      <pre className={code}>node circuits/agent/check-launch.js 0</pre>
      <p className="mt-3 text-sm">Or buy the same check over x402 for 0.01 of the payment token:</p>
      <pre className={code}>{`PAYER_KEY=<testnet key> node circuits/agent/pay-check.js ${API} 0`}</pre>
      <p className="mt-2 text-sm text-muted-foreground">Use a testnet key set aside for this. The client pays only the known test token and never more than 0.01.</p>
    </Panel>
  );
}
