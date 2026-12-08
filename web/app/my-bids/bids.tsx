"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatUnits, type Address } from "viem";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  auctionAbi, claimBid, claimRefund, commitmentOf, findReceipt, loadOpenings, phaseOf, readAuction, revealBid,
  storageKey, type AuctionState, type Opening,
} from "../auction/bidder";
import { pricePerToken, tokensOf, type Units } from "../auction/data";
import { useRuleGate } from "../auction/gate";
import type { Receipt } from "../auction/seal";
import { client } from "../chain";
import { ADDRESSES, CHAIN_ID } from "../deployments";
import { span } from "../format";
import { useLaunches, type Launch } from "../launches";
import { connect, within } from "../launch/wallet";
import { inText } from "../text";
import { Warnings } from "../trade/warnings";
import { ConnectGate, Empty, Panel } from "@/components/blocks";
import { useNow } from "../wallet/now";

const TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const PHASES = {
  commit: ["Bidding open", "commitEnd", "closes in"], proving: ["Waiting for the proof", "proveEnd", "due within"],
  reveal: ["Reveal now", "revealEnd", "reveals close in"], "open-settlement": ["Anyone can settle", "voidAt", "void in"],
  settled: ["Settled", null, ""], void: ["Void", null, ""],
} as const;

type Found = { state: AuctionState; openings: Opening[]; owed: bigint };

export function MyBids() {
  return <ConnectGate why="Connect your wallet to see your bids.">{(account) => <List key={account} account={account} />}</ConnectGate>;
}

function List({ account }: { account: Address }) {
  const list = useLaunches();
  // how many auctions turned out to hold nothing of this wallet's
  const [none, setNone] = useState<Set<number>>(new Set());
  const empty = useCallback((id: number) => setNone((s) => new Set(s).add(id)), []);
  if (list === "error") return <p role="alert" className="text-warn">Could not read testnet. Reload to try again.</p>;
  if (!list) return <Skeleton className="h-64" />;
  const auctions = list.filter((l) => l.hasAuction);
  return (
    <>
      <ul className="space-y-4">
        {auctions.map((l) => <Auction key={l.id} launch={l} account={account} empty={empty} />)}
      </ul>
      {none.size === auctions.length && (
        <Panel className="max-w-md">
          <Empty action={<Link className="underline" href="/?tab=auctions">See the auctions</Link>}>No bids from this wallet or saved in this browser.</Empty>
        </Panel>
      )}
    </>
  );
}

function Auction({ launch, account, empty }: { launch: Launch; account: Address; empty: (id: number) => void }) {
  const address = launch.auction;
  const [found, setFound] = useState<Found | "none" | "error">();

  const refresh = useCallback(async () => {
    try {
      const openings = loadOpenings(localStorage, storageKey(CHAIN_ID, address)).filter((o) => o.bidder.toLowerCase() === account.toLowerCase());
      const [state, owed] = await within(Promise.all([
        readAuction(client, address),
        client.readContract({ address, abi: auctionAbi, functionName: "refunds", args: [account] }),
      ]));
      const onChain = state.bids.some((b) => b.bidder.toLowerCase() === account.toLowerCase());
      if (!onChain && !openings.length && owed === BigInt(0)) {
        setFound("none");
        empty(launch.id);
      } else setFound({ state, openings, owed });
    } catch {
      setFound("error");
    }
  }, [address, account, empty, launch.id]);
  useEffect(() => {
    const first = setTimeout(refresh);
    return () => clearTimeout(first);
  }, [refresh]);

  if (found === "none") return null;
  if (found === "error") return <li><Panel className="text-warn">Could not read the auction for <bdi>{launch.symbol}</bdi>.</Panel></li>;
  if (!found) return <li><Skeleton className="h-24" /></li>;
  return <Bids launch={launch} account={account} found={found} refresh={refresh} />;
}

function Bids({ launch, account, found, refresh }: { launch: Launch; account: Address; found: Found; refresh: () => Promise<void> }) {
  const { state, openings, owed } = found;
  const { config, bids, price } = state;
  const address = launch.auction;
  const phase = phaseOf(state);
  const [title, deadline, until] = PHASES[phase];
  const now = useNow(1000);
  const gate = useRuleGate(address);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({});

  useEffect(() => {
    if (!state.settled) return;
    Promise.all(openings.map(async (o) => [o.salt, await findReceipt(client, ADDRESSES.RelayHub as Address, CHAIN_ID, address, o)] as const)).then(
      (all) => setReceipts(Object.fromEntries(all.filter((r): r is readonly [string, Receipt] => r[1] !== null))),
      () => {}, // a receipt is a convenience: the chain's allocation is the record
    );
  }, [state.settled, openings, address]);

  const units: Units = { tick: config.tick, lot: config.lot, tokenDecimals: 18, quoteDecimals: launch.quoteDecimals };
  const name = inText(launch.symbol);
  const money = (ticks: bigint) => `${formatUnits(ticks * config.tick, launch.quoteDecimals)} ${launch.quoteSymbol}`;
  const perToken = (ticks: bigint) => `${pricePerToken(ticks, units)} ${launch.quoteSymbol} per ${name}`;
  const mine = bids.filter((b) => b.bidder.toLowerCase() === account.toLowerCase());
  const opening = (commitment: bigint) => openings.find((o) => commitmentOf(o) === commitment);
  // saved here but not on chain: evicted by a larger deposit, or the commit never landed
  const lost = openings.filter((o) => !bids.some((b) => b.commitment === commitmentOf(o)));

  async function act(f: (c: Parameters<typeof claimBid>[0]) => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      const wallet = await connect();
      await f({ client, wallet, account: wallet.account.address });
      await refresh();
    } catch (e) {
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  return (
    <li>
      <Panel className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold"><Link className="underline" href={`/trade?id=${launch.id}`}><bdi>{launch.symbol}</bdi> auction</Link></h2>
        <Badge variant="outline">{title}</Badge>
        {deadline && now > 0 && <span className="text-sm text-muted-foreground tabular-nums">{until} {span(Number(config[deadline]) - now)}</span>}
        {phase === "settled" && <span className="text-sm">{price === BigInt(0) ? "Nothing was sold." : `Everyone pays ${perToken(price)}.`}</span>}
      </div>
      <Warnings lines={gate.warned} before="bid" />
      <ul className="space-y-3 text-sm">
        {mine.map((b) => {
          const o = opening(b.commitment);
          const receipt = o && receipts[o.salt];
          return (
            <li key={b.index} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3">
              <div className="min-w-0 flex-1">
                <p className="tabular-nums">
                  Deposit {money(BigInt(b.depositTicks))}
                  {o ? `, ${tokensOf(o.qty, units)} ${name} at up to ${perToken(BigInt(o.price))}` : ", bid not saved in this browser"}
                </p>
                {phase === "settled" && <p className="font-medium">{b.allocation ? `Won ${tokensOf(b.allocation, units)} ${name}.` : "Won nothing."}</p>}
                {b.revealed && phase !== "settled" && <p className="text-muted-foreground">Revealed.</p>}
                {receipt && (
                  <p className="text-muted-foreground">
                    Receipt from the prover: <a className="underline" href={TX + receipt.settledIn} target="_blank" rel="noopener noreferrer">settlement</a>
                  </p>
                )}
              </div>
              {phase === "reveal" && !b.revealed && o && <Button size="sm" disabled={busy} onClick={() => act((c) => revealBid(c, address, b.index, o))}>Reveal</Button>}
              {(phase === "settled" || phase === "void") && (b.claimed
                ? <span className="text-muted-foreground">Claimed</span>
                : <Button size="sm" disabled={busy} onClick={() => act((c) => claimBid(c, address, b.index))}>Claim</Button>)}
            </li>
          );
        })}
        {lost.map((o) => (
          <li key={o.salt} className="border-t pt-3 text-muted-foreground">
            {tokensOf(o.qty, units)} {name} at up to {perToken(BigInt(o.price))}: not on chain (outbid for its place, or never committed).
          </li>
        ))}
      </ul>
      {owed !== BigInt(0) && (
        <Button size="sm" disabled={busy} onClick={() => act((c) => claimRefund(c, address))}>
          Collect your returned deposit: {formatUnits(owed, launch.quoteDecimals)} {launch.quoteSymbol}
        </Button>
      )}
      {error && <p role="alert" className="break-words text-sm text-warn">{error}</p>}
      </Panel>
    </li>
  );
}
