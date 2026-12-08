"use client";

import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { formatUnits, isAddress, parseUnits, type Address } from "viem";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { client } from "../chain";
import { connect } from "../launch/wallet";
import { inText, ticker } from "../text";
import { Warnings } from "../trade/warnings";
import { useRuleGate } from "./gate";
import { isTaurusAuction, lotsFor, pricePerToken, ticksFor, tokensOf, type Units } from "./data.ts";
import { ADDRESSES, CHAIN_ID, LAUNCH } from "../deployments";
import {
  MAX_DEPOSIT_TICKS, MAX_PRICE_TICKS, MAX_QTY_LOTS, NATIVE, auctionAbi, claimBid, claimRefund, findReceipt, commitBid, commitmentOf, deliverToProver, erc20Abi,
  loadOpenings, newOpening, phaseOf, readAuction, readReveals, revealBid, saveOpening, storageKey, type AuctionState, type Opening,
} from "./bidder";
import type { Receipt } from "./seal.ts";
import type { TeaserData } from "./clearing-teaser";

// the netlist and its evaluator are loaded only when someone asks to watch
const ClearingTeaser = lazy(() => import("./clearing-teaser"));

// openings are sealed through this hub
const HUB = ADDRESSES.RelayHub as Address;
const EXPLORER_TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

// heading, what it means for a bidder, and which deadline is running
const PHASES = {
  commit: { title: "Bidding is open", text: "Bids are sealed: only your deposit is public.", deadline: "commitEnd", until: "Closes in" },
  proving: { title: "Bidding is closed", text: "Waiting for the prover to publish the result and its proof.", deadline: "proveEnd", until: "Proof due in" },
  reveal: { title: "Reveal your bid now", text: "No proof arrived. A bid that stays unrevealed loses part of its deposit.", deadline: "revealEnd", until: "Reveals close in" },
  "open-settlement": { title: "Anyone can settle", text: "Reveals are closed. The result can now be proved from the revealed bids.", deadline: "voidAt", until: "Void in" },
  settled: { title: "Sold", text: "Claim your tokens and the unspent deposit.", deadline: null, until: "" },
  void: { title: "Auction void", text: "Nobody settled in time. Claim your deposit; bids never revealed lose part of it.", deadline: null, until: "" },
} as const;

type Unit = { symbol: string; decimals: number };

const span = (seconds: number) => {
  const d = Math.floor(seconds / 86400), h = Math.floor(seconds / 3600) % 24, m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m ${s}s` : `${m}m ${String(s).padStart(2, "0")}s`;
};

/** Counts down on the chain's clock: `skew` is chain time minus this computer's. */
function Countdown({ to, skew, label }: { to: bigint; skew: number; label: string }) {
  const [left, setLeft] = useState<number>();
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Number(to) - Math.floor(Date.now() / 1000) - skew));
    const first = setTimeout(tick);
    const timer = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [to, skew]);
  return (
    <p className="mt-3">
      <span className="text-muted-foreground">{label}</span>{" "}
      <time className="text-2xl tabular-nums" dateTime={new Date(Number(to) * 1000).toISOString()} title={new Date(Number(to) * 1000).toLocaleString()}>
        {left === undefined ? "…" : span(left)}
      </time>
    </p>
  );
}

/** "Watch how the price is found": the auction's own bids when they are all public, an example otherwise. */
function Watch({ address, state, price, lots }: {
  address: Address; state: AuctionState; price: (ticks: number) => string; lots: (lots: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const [real, setReal] = useState<TeaserData | null>();
  // only the reveal fallback publishes openings; the bids it left out were left out of the proof too
  const revealed = state.settled ? state.bids.filter((b) => b.revealed).map((b) => b.index) : [];
  const key = revealed.join();

  useEffect(() => {
    if (!open || !key) return;
    const wanted = key.split(",").map(Number);
    readReveals(client, address, state.config.proveEnd, wanted).then(
      (found) => setReal(found && {
        bids: found.map((b) => ({ ...b, funded: true })),
        reserve: Number(state.config.reservePrice),
        supply: Number(state.config.supplyLots),
      }),
      () => setReal(null),
    );
  }, [open, key, address, state.config]);

  const waiting = key !== "" && real === undefined;
  return (
    <details className="mt-6" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Watch how the price is found</summary>
      <div className="mt-2">
        {open && (waiting ? (
          <p className="text-sm">Reading the revealed bids…</p>
        ) : (
          <Suspense fallback={<p className="text-sm">Loading the netlist…</p>}>
            <ClearingTeaser key={real ? "real" : "example"} data={real ?? undefined} price={price} lots={lots} />
          </Suspense>
        ))}
      </div>
    </details>
  );
}

/** The auction panel. A page that knows its auction passes it (with key={auction}); otherwise ?a= or the demo. */
export function Auction({ auction, compact, noNewBids }: {
  auction?: Address; compact?: boolean;
  /** why no new bid is offered; revealing, claiming and refunds always are */
  noNewBids?: string;
}) {
  const [chosenAddress, setAddress] = useState<Address>();
  const candidate = auction ?? chosenAddress;
  // nothing is read from, shown for or sent to an address until it is known to be ours
  const [verdict, setVerdict] = useState<{ of: Address; ours: boolean }>();
  const address = verdict?.ours && verdict.of === candidate ? candidate : undefined;
  const [state, setState] = useState<AuctionState>();
  const [tokenUnit, setUnit] = useState<Unit>();
  const [account, setAccount] = useState<Address>();
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [owed, setOwed] = useState(BigInt(0));
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({});
  const [skew, setSkew] = useState(0);
  // the compact panel sits in the trade page, which checks the rule itself
  const gate = useRuleGate(compact ? undefined : address);

  useEffect(() => {
    if (!candidate) return;
    isTaurusAuction(client, candidate, LAUNCH.LaunchFactory as Address, ADDRESSES.OpeningAuction as Address).then(
      (ours) => setVerdict({ of: candidate, ours }),
      (e) => setError(`Could not check this address: ${(e as Error).message.split("\n")[0]}. Reload to try again.`),
    );
  }, [candidate]);

  const terms = useRef<{ of: Address; config: AuctionState["config"] }>(undefined);
  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      const next = await readAuction(client, address, terms.current?.of === address ? terms.current.config : undefined);
      terms.current = { of: address, config: next.config };
      setState(next);
      setSkew(Number(next.now) - Math.floor(Date.now() / 1000));
      if (account) setOwed(await client.readContract({ address, abi: auctionAbi, functionName: "refunds", args: [account] }));
      setOpenings(loadOpenings(localStorage, storageKey(CHAIN_ID, address)));
    } catch (e) {
      setError(`Could not read the auction: ${(e as Error).message.split("\n")[0]}`);
    }
  }, [address, account]);

  // the deployed demo auction, or ?a=0x… for another one; read in the browser so the page stays a static file
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("a");
    const chosen = a ?? ADDRESSES.OpeningAuction;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL is only known in the browser
    if (chosen && isAddress(chosen)) setAddress(chosen);
  }, []);

  // the countdown runs by itself, so the chain is polled slowly, more slowly once it is over, and not in a hidden tab
  const over = state ? state.settled || state.now >= state.config.voidAt : false;
  useEffect(() => {
    const first = setTimeout(refresh);
    return () => clearTimeout(first);
  }, [refresh]);
  useEffect(() => {
    const seen = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(seen, over ? 60_000 : 10_000);
    document.addEventListener("visibilitychange", seen);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", seen); };
  }, [refresh, over]);

  const settled = state?.settled;
  useEffect(() => {
    if (!address || !settled) return;
    const missing = openings.filter((o) => !receipts[o.salt]);
    if (!missing.length) return;
    Promise.all(missing.map(async (o) => [o.salt, await findReceipt(client, HUB, CHAIN_ID, address, o)] as const)).then(
      (found) => {
        const got = found.filter((f): f is readonly [string, Receipt] => f[1] !== null);
        if (!got.length) return;
        setReceipts((r) => ({ ...r, ...Object.fromEntries(got) }));
        toast.info("Your receipt from the prover arrived.", { id: "receipt" });
      },
      () => {}, // a receipt is a convenience: the result table is the record
    );
  }, [address, settled, openings, receipts]);

  const token = state?.config.token;
  const [sale, setSale] = useState<Unit>();
  useEffect(() => {
    if (!token) return;
    Promise.all([
      client.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
      client.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
    ]).then(([symbol, decimals]) => setSale({ symbol: inText(ticker(symbol)), decimals }), (e) => setError(String(e)));
  }, [token]);

  const currency = state?.config.currency;
  useEffect(() => {
    if (!currency || currency === NATIVE) return;
    Promise.all([
      client.readContract({ address: currency, abi: erc20Abi, functionName: "symbol" }),
      client.readContract({ address: currency, abi: erc20Abi, functionName: "decimals" }),
    ]).then(([symbol, decimals]) => setUnit({ symbol: ticker(symbol), decimals }), (e) => setError(String(e)));
  }, [currency]);

  async function clients() {
    const wallet = await connect();
    setAccount(wallet.account.address);
    return { client, wallet, account: wallet.account.address };
  }

  async function act(f: () => Promise<string | void>) {
    setBusy(true);
    setError("");
    try {
      const done = await f();
      if (done) toast.success(done, { duration: 15_000 });
    } catch (e) {
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
    await refresh();
  }

  if (candidate && !address)
    return (
      <p className="mt-8" role="status">
        {verdict?.of === candidate ? "This address is not a Taurus auction." : error || "Checking the auction…"}
      </p>
    );
  if (!address)
    return (
      <form className="mt-8" action={(f) => {
        const a = String(f.get("a")).trim();
        if (!isAddress(a)) return setError("That is not an address.");
        window.history.replaceState(null, "", `?a=${a}`);
        setError("");
        setAddress(a);
      }}>
        <label>Auction address<Input name="a" className="mt-1" placeholder="0x…" required /></label>
        <Button type="submit" className="mt-3">Open</Button>
        {error && <p role="alert" className="mt-3 text-warn">{error}</p>}
      </form>
    );

  const alerts = error && <p role="alert" className="mt-4 break-words text-warn">{error}</p>;
  // no amount is shown or parsed before both currencies' decimals are known
  const quote = state?.config.currency === NATIVE ? { symbol: "OKB", decimals: 18 } : tokenUnit;
  if (!state || !quote || !sale) return <div className="mt-8"><p>Reading the auction…</p>{alerts}</div>;

  const { config, bids } = state;
  const phase = phaseOf(state);
  const { title, text, deadline, until } = PHASES[phase];
  const units: Units = { tick: config.tick, lot: config.lot, tokenDecimals: sale.decimals, quoteDecimals: quote.decimals };
  const perToken = (ticks: bigint) => `${pricePerToken(ticks, units)} ${quote.symbol} per ${sale.symbol}`;
  const tokens = (lots: bigint | number) => `${tokensOf(lots, units)} ${sale.symbol}`;
  const money = (ticks: bigint) => `${formatUnits(ticks * config.tick, quote.decimals)} ${quote.symbol}`;
  const mine = openings.map((o) => ({ o, bid: bids.find((b) => b.commitment === commitmentOf(o)) }));
  const isMine = (b: (typeof bids)[number]) => mine.some((m) => m.bid?.index === b.index) || b.bidder.toLowerCase() === account?.toLowerCase();
  const won = bids.filter(isMine).reduce((sum, b) => sum + b.allocation, BigInt(0));
  const key = storageKey(CHAIN_ID, address);
  const cost = Number(config.forfeitBps) / 100;

  return (
    <>
      <Card className="mt-4" aria-live="polite">
        <CardContent>
        <Badge variant={phase === "commit" ? "default" : "secondary"}>{{ commit: "Live", proving: "Closed", reveal: "Reveal", "open-settlement": "Closed", settled: "Settled", void: "Void" }[phase]}</Badge>
        <h2 className="mt-3 text-2xl font-semibold">{title}</h2>
        <p className="mt-1">{text}</p>
        {deadline && <Countdown to={config[deadline]} skew={skew} label={until} />}
        {phase === "settled" && (
          <>
            <p className="mt-3 text-2xl font-semibold">{state.price === BigInt(0) ? "Nothing was sold." : `Everyone pays ${perToken(state.price)}`}</p>
            {mine.length > 0 && <p className="mt-1 text-lg">{won === BigInt(0) ? "You won nothing; your deposit is refundable." : `You won ${tokens(won)}.`}</p>}
          </>
        )}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm tabular-nums">
          <dt className="text-muted-foreground">For sale</dt><dd>{tokens(config.supplyLots)}</dd>
          <dt className="text-muted-foreground">Lowest price</dt><dd>{perToken(config.reservePrice)}</dd>
          <dt className="text-muted-foreground">Bids</dt><dd>{bids.length} of 16</dd>
          {!compact && <><dt className="text-muted-foreground">Auction</dt><dd className="break-all font-mono">{address}</dd></>}
        </dl>
        </CardContent>
      </Card>

      {owed !== BigInt(0) && (
        <Button className="mt-4" disabled={busy} onClick={() => act(async () => { await claimRefund(await clients(), address); return "Refund collected."; })}>
          Collect your evicted deposit: {formatUnits(owed, quote.decimals)} {quote.symbol}
        </Button>
      )}
      {alerts}

      {phase === "commit" && <div className={gate.warned.length ? "mt-4" : ""}><Warnings lines={gate.warned} before="bid" /></div>}
      {phase === "commit" && (noNewBids ?? gate.noNewBids) && <p role="alert" className="mt-4 text-warn">{noNewBids ?? gate.noNewBids}</p>}
      {phase === "commit" && !(noNewBids ?? gate.noNewBids) && (
        <Card className="mt-6">
        <CardHeader><CardTitle><h2>Place a sealed bid</h2></CardTitle></CardHeader>
        <CardContent>
        <form className="space-y-3" action={(f) => act(async () => {
          const c = await clients();
          const price = ticksFor(String(f.get("price")), units);
          if (BigInt(price) < config.reservePrice) throw new Error(`The lowest price is ${perToken(config.reservePrice)}.`);
          if (price > MAX_PRICE_TICKS) throw new Error(`The highest price here is ${perToken(BigInt(MAX_PRICE_TICKS))}.`);
          const lots = lotsFor(String(f.get("quantity")), units);
          if (lots === null || lots < 1 || lots > MAX_QTY_LOTS)
            throw new Error(`Buy a multiple of ${tokens(1)}, up to ${tokens(MAX_QTY_LOTS)}.`);
          const deposit = Number(parseUnits(String(f.get("deposit")), quote.decimals) / config.tick);
          if (deposit < price * lots) throw new Error(`The deposit must be at least ${money(BigInt(price * lots))}.`);
          if (deposit < Number(config.minDepositTicks)) throw new Error(`The smallest deposit is ${money(config.minDepositTicks)}.`);
          if (deposit > MAX_DEPOSIT_TICKS) throw new Error(`The largest deposit is ${money(BigInt(MAX_DEPOSIT_TICKS))}.`);
          const opening = newOpening(c.account, price, lots);
          await commitBid(c, address, opening, BigInt(deposit) * config.tick, localStorage, key);
          const unsent = "If no result appears, you have to reveal here or lose part of your deposit, so download the backup below.";
          try {
            await deliverToProver(c, HUB, address, CHAIN_ID, opening);
          } catch (e) {
            return `Bid committed, but sending it to the prover failed: ${(e as Error).message.split("\n")[0]}. ${unsent}`;
          }
          return `Bid committed and sealed to the prover at ${perToken(BigInt(price))}. The prover settles within about 5 minutes after bidding closes. ${unsent}`;
        })}>
          <Label htmlFor="price">Highest price per {sale.symbol}, in {quote.symbol}</Label>
          <Input id="price" name="price" inputMode="decimal" required aria-describedby="price-help" />
          <p id="price-help" className="text-sm text-muted-foreground">Steps of {pricePerToken(BigInt(1), units)}, from {pricePerToken(config.reservePrice, units)} to {pricePerToken(BigInt(MAX_PRICE_TICKS), units)}. You never pay more than this, and usually less.</p>
          <Label htmlFor="quantity">{sale.symbol} to buy</Label>
          <Input id="quantity" name="quantity" inputMode="decimal" required aria-describedby="quantity-help" />
          <p id="quantity-help" className="text-sm text-muted-foreground">In multiples of {tokensOf(1, units)}, up to {tokensOf(MAX_QTY_LOTS, units)}.</p>
          <Label htmlFor="deposit">Deposit, in {quote.symbol}</Label>
          <Input id="deposit" name="deposit" inputMode="decimal" required aria-describedby="deposit-help" />
          <p id="deposit-help" className="text-sm text-muted-foreground">At least price × amount. The deposit is public, so add a margin to keep your price private. What you do not spend comes back.</p>
          {bids.length === 16 && <p>All 16 places are taken. A deposit above {money(BigInt(Math.min(...bids.map((b) => b.depositTicks))))} takes the smallest one.</p>}
          <Button type="submit" disabled={busy}>{busy ? "Working…" : "Commit bid"}</Button>
        </form>
        </CardContent>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader><CardTitle><h2>Your bids</h2></CardTitle></CardHeader>
        <CardContent>
        <p className="mt-1 text-sm text-muted-foreground">Kept in this browser only. Without them you cannot reveal, so download a backup and keep it private.</p>
        {mine.length === 0 && <p className="mt-3">None yet.</p>}
        <ul className="mt-3 space-y-3">
          {mine.map(({ o, bid }) => (
            <li key={o.salt} className="rounded-lg border p-3">
              <p>{tokens(o.qty)} at up to {perToken(BigInt(o.price))}</p>
              <p className="text-sm text-muted-foreground">
                {bid ? `Bid #${bid.index}, deposit ${money(BigInt(bid.depositTicks))}${bid.revealed ? ", revealed" : ""}` : "Not on chain: evicted, or the commit never landed"}
              </p>
              {bid && phase === "reveal" && !bid.revealed && (
                <Button className="mt-2" disabled={busy} onClick={() => act(async () => { await revealBid(await clients(), address, bid.index, o); return "Revealed."; })}>
                  Reveal bid #{bid.index}
                </Button>
              )}
              {receipts[o.salt] && (
                <p className="mt-2 text-sm">
                  Receipt from the prover (a notification, not a secret): {tokens(receipts[o.salt].lots)} at {perToken(BigInt(receipts[o.salt].price))}, in{" "}
                  <a className="break-all underline" href={`${EXPLORER_TX}${receipts[o.salt].settledIn}`} target="_blank" rel="noopener noreferrer">
                    {receipts[o.salt].settledIn.slice(0, 10)}…
                  </a>
                </p>
              )}
              <p className="mt-2 text-sm">
                <a className="underline" download={`taurus-bid-${o.salt.slice(0, 8)}.json`} href={`data:application/json,${encodeURIComponent(JSON.stringify(o))}`}>Download backup</a>
              </p>
            </li>
          ))}
        </ul>
        <form className="mt-4" action={(f) => act(async () => {
          const file = f.get("backup") as File;
          const o = JSON.parse(await file.text()) as Opening;
          if (!bids.some((b) => b.commitment === commitmentOf(o))) throw new Error("That backup matches no bid in this auction.");
          saveOpening(localStorage, key, o);
          return "Backup restored.";
        })}>
          <Label htmlFor="backup">Restore a backup file</Label>
          <Input id="backup" name="backup" type="file" accept="application/json,.json" className="mt-1" required />
          <Button type="submit" variant="outline" className="mt-2" disabled={busy}>Restore</Button>
        </form>
        </CardContent>
      </Card>

      {(phase === "settled" || phase === "void") && (
        <Card className="mt-6">
          <CardHeader><CardTitle><h2>All bids</h2></CardTitle></CardHeader>
          <CardContent>
          <Table>
            <TableHeader><TableRow><TableHead>Bid</TableHead><TableHead>Bidder</TableHead><TableHead>Won</TableHead><TableHead><span className="sr-only">Claim</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {bids.map((b) => (
                <TableRow key={b.index}>
                  <TableCell>#{b.index}</TableCell>
                  <TableCell className="font-mono">{b.bidder.slice(0, 6)}…{b.bidder.slice(-4)}{isMine(b) && " (you)"}</TableCell>
                  <TableCell>{tokens(b.allocation)}</TableCell>
                  <TableCell>
                    {b.claimed ? "claimed" : (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => act(async () => { await claimBid(await clients(), address, b.index); return `Claimed bid #${b.index}.`; })}>
                        Claim<span className="sr-only"> bid #{b.index}</span>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-2 text-sm text-muted-foreground">A claim always pays the bidder, whoever sends it. Losing bid prices stay private unless revealed.</p>
          </CardContent>
        </Card>
      )}

      <Watch address={address} state={state} price={(ticks) => perToken(BigInt(ticks))} lots={tokens} />

      <details className="mt-6 text-sm">
        <summary className="font-semibold">What you are trusting</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Until bidding closes your bid is time-locked: nobody can read it, the Taurus prover included. This relies on the drand randomness network keeping its key split and running.</li>
          <li>After closing, the prover can read your bid; the launcher and the public cannot.</li>
          <li>A bid that is invalid or never opened loses {cost}% of its deposit.</li>
          <li>The proof key&apos;s first setup phase is a public ceremony; the second had a single contributor, which is fine on testnet only.</li>
          <li>If no proof arrives, someone with several bids can choose which to reveal, at {cost}% for each one withheld.</li>
          <li>Bids at the same price are filled in slot order, which is the order they were committed until a slot changes hands.</li>
          <li>With all 16 places taken, a larger deposit evicts the smallest one, which is refunded. This can happen up to the last block.</li>
        </ul>
      </details>

    </>
  );
}
