"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createPublicClient, createWalletClient, custom, defineChain, formatUnits, http, isAddress, parseUnits,
  type Address, type EIP1193Provider,
} from "viem";
import { ADDRESSES, CHAIN_ID } from "../deployments";
import {
  MAX_DEPOSIT_TICKS, MAX_PRICE_TICKS, MAX_QTY_LOTS, NATIVE, auctionAbi, claimBid, claimRefund, findReceipt, commitBid, commitmentOf, deliverToProver, erc20Abi,
  loadOpenings, newOpening, phaseOf, readAuction, revealBid, saveOpening, storageKey, type AuctionState, type Opening,
} from "./bidder";
import type { Receipt } from "./seal.ts";

const RPC = process.env.NEXT_PUBLIC_RPC ?? (CHAIN_ID === 196 ? "https://rpc.xlayer.tech" : "https://testrpc.xlayer.tech");
// the message hub openings are sealed through
const HUB = (process.env.NEXT_PUBLIC_HUB ?? ADDRESSES.RelayHub) as Address;
const EXPLORER_TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
const chain = defineChain({
  id: CHAIN_ID,
  name: "Testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const client = createPublicClient({ chain, transport: http(RPC) });
const provider = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum;

const PHASES = {
  commit: "Bidding is open. Bids are sealed: only your deposit is public.",
  proving: "Bidding is closed. Waiting for the prover to publish the clearing proof.",
  reveal: "No proof arrived. Reveal your bid now, or lose part of your deposit.",
  "open-settlement": "Reveals are closed. Anyone can now settle from the revealed bids.",
  settled: "Settled. Claim your tokens and the unspent deposit.",
  void: "Nobody settled in time. Claim your deposit; bids never revealed lose part of it.",
};

const input = "mt-1 block w-full rounded border border-foreground/30 bg-background px-3 py-2";
const button = "rounded border border-foreground/40 px-4 py-2 font-medium disabled:opacity-50";

type Unit = { symbol: string; decimals: number };

export function Auction() {
  const [address, setAddress] = useState<Address>();
  const [state, setState] = useState<AuctionState>();
  const [tokenUnit, setUnit] = useState<Unit>();
  const [account, setAccount] = useState<Address>();
  const [openings, setOpenings] = useState<Opening[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [owed, setOwed] = useState(BigInt(0));
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({});

  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      setState(await readAuction(client, address));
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

  useEffect(() => {
    const first = setTimeout(refresh);
    const timer = setInterval(refresh, 5000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [refresh]);

  const settled = state?.settled;
  useEffect(() => {
    if (!address || !settled) return;
    const missing = openings.filter((o) => !receipts[o.salt]);
    if (!missing.length) return;
    Promise.all(missing.map(async (o) => [o.salt, await findReceipt(client, HUB, CHAIN_ID, address, o)] as const)).then(
      (found) => {
        const got = found.filter((f): f is readonly [string, Receipt] => f[1] !== null);
        if (got.length) setReceipts((r) => ({ ...r, ...Object.fromEntries(got) }));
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
    ]).then(([symbol, decimals]) => setSale({ symbol, decimals }), (e) => setError(String(e)));
  }, [token]);

  const currency = state?.config.currency;
  useEffect(() => {
    if (!currency || currency === NATIVE) return;
    Promise.all([
      client.readContract({ address: currency, abi: erc20Abi, functionName: "symbol" }),
      client.readContract({ address: currency, abi: erc20Abi, functionName: "decimals" }),
    ]).then(([symbol, decimals]) => setUnit({ symbol, decimals }), (e) => setError(String(e)));
  }, [currency]);

  async function clients() {
    const eth = provider();
    if (!eth) throw new Error("No wallet found in this browser.");
    const wallet = createWalletClient({ chain, transport: custom(eth) });
    const [selected] = await wallet.requestAddresses();
    if ((await wallet.getChainId()) !== CHAIN_ID) await wallet.switchChain({ id: CHAIN_ID });
    setAccount(selected);
    return { client, wallet: createWalletClient({ account: selected, chain, transport: custom(eth) }), account: selected };
  }

  async function act(f: () => Promise<string | void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      setNote((await f()) ?? "");
    } catch (e) {
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
    await refresh();
  }

  if (!address)
    return (
      <form className="mt-8" action={(f) => {
        const a = String(f.get("a")).trim();
        if (!isAddress(a)) return setError("That is not an address.");
        window.history.replaceState(null, "", `?a=${a}`);
        setError("");
        setAddress(a);
      }}>
        <label>Auction address<input name="a" className={input} placeholder="0x…" required /></label>
        <button className={`${button} mt-3`}>Open</button>
        {error && <p role="alert" className="mt-3 text-red-700 dark:text-red-400">{error}</p>}
      </form>
    );

  const alerts = (
    <>
      {error && <p role="alert" className="mt-4 break-words text-red-700 dark:text-red-400">{error}</p>}
      {note && <p role="status" className="mt-4 break-words">{note}</p>}
    </>
  );
  // no amount is shown or parsed before the currency's decimals are known
  const unit = state?.config.currency === NATIVE ? { symbol: "OKB", decimals: 18 } : tokenUnit;
  if (!state || !unit) return <div className="mt-8"><p>Reading the auction…</p>{alerts}</div>;

  const { config, bids } = state;
  const phase = phaseOf(state);
  const money = (ticks: bigint) => `${formatUnits(ticks * config.tick, unit.decimals)} ${unit.symbol}`;
  const time = (t: bigint) => new Date(Number(t) * 1000).toLocaleString();
  const mine = openings.map((o) => ({ o, bid: bids.find((b) => b.commitment === commitmentOf(o)) }));
  const own = bids.filter((b) => account && b.bidder.toLowerCase() === account.toLowerCase());
  const key = storageKey(CHAIN_ID, address);

  return (
    <>
      <p className="mt-4 break-all font-mono text-sm">{address}</p>

      <section className="mt-6" aria-live="polite">
        <h2 className="text-xl font-semibold">Phase: {phase}</h2>
        <p className="mt-1">{PHASES[phase]}</p>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>Bidding closes</dt><dd>{time(config.commitEnd)}</dd>
          <dt>Proof due</dt><dd>{time(config.proveEnd)}</dd>
          <dt>Reveals close</dt><dd>{time(config.revealEnd)}</dd>
          <dt>Void after</dt><dd>{time(config.voidAt)}</dd>
          <dt>Supply</dt><dd>{String(config.supplyLots)} lots{sale && ` of ${formatUnits(config.lot, sale.decimals)} ${sale.symbol}`}</dd>
          <dt>Price step</dt><dd>{money(BigInt(1))} per lot</dd>
          <dt>Reserve price</dt><dd>{money(config.reservePrice)} per lot</dd>
          <dt>An invalid or unopened bid costs</dt><dd>{Number(config.forfeitBps) / 100}% of its deposit</dd>
          <dt>Bids</dt><dd>{bids.length} of 16</dd>
        </dl>
      </section>

      <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">
        <li>The Taurus prover can read your bid once sent; the launcher and the public cannot.</li>
        <li>The proof key&apos;s first setup phase is a public ceremony; the second had a single contributor, which is fine on testnet only.</li>
        <li>If no proof arrives, someone with several bids can choose which to reveal, at that cost for each one withheld.</li>
        <li>Bids at the same price are filled in slot order, which is the order they were committed until a slot changes hands.</li>
        <li>With all 16 slots taken, a larger deposit evicts the smallest one, which is refunded. This can happen up to the last block.</li>
      </ul>

      {owed !== BigInt(0) && (
        <button className={`${button} mt-4`} disabled={busy} onClick={() => act(async () => { await claimRefund(await clients(), address); return "Refund collected."; })}>
          Collect your evicted deposit: {formatUnits(owed, unit.decimals)} {unit.symbol}
        </button>
      )}

      <button className={`${button} mt-4`} disabled={busy} onClick={() => act(async () => { await clients(); })}>
        {account ? `Wallet ${account.slice(0, 6)}…${account.slice(-4)}` : "Connect wallet"}
      </button>
      {alerts}

      {phase === "commit" && (
        <form className="mt-8 space-y-4" action={(f) => act(async () => {
          const c = await clients();
          const ticks = (name: string) => {
            const wei = parseUnits(String(f.get(name)), unit.decimals);
            if (wei % config.tick !== BigInt(0)) throw new Error(`${name} must be a multiple of ${money(BigInt(1))}`);
            return Number(wei / config.tick);
          };
          const deposit = ticks("deposit");
          if (deposit < Number(config.minDepositTicks)) throw new Error(`deposit is below the minimum, ${money(config.minDepositTicks)}`);
          if (deposit > MAX_DEPOSIT_TICKS) throw new Error("deposit is too large for this auction");
          const opening = newOpening(c.account, ticks("price"), Number(f.get("quantity")));
          await commitBid(c, address, opening, BigInt(deposit) * config.tick, localStorage, key);
          const unsent = "Come back in the reveal window if no result appears, or you lose part of your deposit. Keep the backup below.";
          try {
            await deliverToProver(c, HUB, address, CHAIN_ID, opening);
          } catch (e) {
            return `Bid committed, but sending it to the prover failed: ${(e as Error).message.split("\n")[0]}. ${unsent}`;
          }
          return `Bid committed and sealed to the prover. ${unsent}`;
        })}>
          <h2 className="text-xl font-semibold">Place a sealed bid</h2>
          <label className="block">Highest price per lot ({unit.symbol}), up to {money(BigInt(MAX_PRICE_TICKS))}
            <input name="price" className={input} inputMode="decimal" required />
          </label>
          <label className="block">Quantity in lots, 1 to {MAX_QTY_LOTS}
            <input name="quantity" className={input} type="number" min={1} max={MAX_QTY_LOTS} required />
          </label>
          <label className="block">Deposit ({unit.symbol}), at least price × quantity
            <input name="deposit" className={input} inputMode="decimal" required />
          </label>
          {bids.length === 16 && (
            <p>All 16 slots are taken. Your deposit must be above {money(BigInt(Math.min(...bids.map((b) => b.depositTicks))))} to take one.</p>
          )}
          <p className="text-sm">Your deposit is public. If it equals price × quantity, it shows the most you would spend, so add a margin. The unspent part is refunded.</p>
          <button className={button} disabled={busy}>{busy ? "Working…" : "Commit bid"}</button>
        </form>
      )}

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Your bids in this browser</h2>
        {mine.length === 0 && <p className="mt-2">None.</p>}
        <ul className="mt-2 space-y-3">
          {mine.map(({ o, bid }) => (
            <li key={o.salt} className="rounded border border-foreground/20 p-3">
              <p>{o.qty} lots at up to {money(BigInt(o.price))} each{!bid && " (not on chain: evicted, or the commit never landed)"}</p>
              {bid && <p className="text-sm">Bid #{bid.index}, deposit {money(BigInt(bid.depositTicks))}{bid.revealed && ", revealed"}</p>}
              {receipts[o.salt] && (
                <p className="mt-1 text-sm">
                  Receipt from the prover (a notification, not a secret): {receipts[o.salt].lots} lots at {money(BigInt(receipts[o.salt].price))} each, settled in{" "}
                  <a className="underline break-all" href={`${EXPLORER_TX}${receipts[o.salt].settledIn}`} target="_blank" rel="noopener noreferrer">
                    {receipts[o.salt].settledIn.slice(0, 10)}…
                  </a>
                </p>
              )}
              {bid && phase === "reveal" && !bid.revealed && (
                <button className={`${button} mt-2`} disabled={busy} onClick={() => act(async () => { await revealBid(await clients(), address, bid.index, o); return "Revealed."; })}>
                  Reveal bid #{bid.index}
                </button>
              )}
              <details className="mt-2 text-sm">
                <summary>Backup (keep it private)</summary>
                <code className="break-all">{JSON.stringify(o)}</code>
              </details>
            </li>
          ))}
        </ul>
        <form className="mt-3" action={(f) => act(async () => {
          const o = JSON.parse(String(f.get("backup"))) as Opening;
          if (!bids.some((b) => b.commitment === commitmentOf(o))) throw new Error("That backup matches no bid in this auction.");
          saveOpening(localStorage, key, o);
          return "Backup restored.";
        })}>
          <label className="block text-sm">Restore a backup<input name="backup" className={input} required /></label>
          <button className={`${button} mt-2`} disabled={busy}>Restore</button>
        </form>
      </section>

      {(phase === "settled" || phase === "void") && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">Result</h2>
          {phase === "settled" && (
            <p className="mt-2">{state.price === BigInt(0) ? "Nothing was sold." : `Everyone pays ${money(state.price)} per lot.`}</p>
          )}
          <table className="mt-3 w-full text-left text-sm">
            <thead><tr><th>Bid</th><th>Bidder</th><th>Lots won</th><th><span className="sr-only">Claim</span></th></tr></thead>
            <tbody>
              {bids.map((b) => (
                <tr key={b.index} className="border-t border-foreground/20">
                  <td className="py-2">#{b.index}</td>
                  <td className="font-mono">{b.bidder.slice(0, 6)}…{b.bidder.slice(-4)}{own.includes(b) && " (you)"}</td>
                  <td>{String(b.allocation)}</td>
                  <td>
                    {b.claimed ? "claimed" : (
                      <button className={button} disabled={busy} onClick={() => act(async () => { await claimBid(await clients(), address, b.index); return `Claimed bid #${b.index}.`; })}>
                        Claim<span className="sr-only"> bid #{b.index}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-sm">A claim always pays the bidder, whoever sends it. Losing bid prices stay private unless revealed.</p>
        </section>
      )}
    </>
  );
}
