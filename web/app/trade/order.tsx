"use client";

// The order panel: amount by typing, slider or chips; the first press quotes, the second signs exactly that.
import { useRef, useState } from "react";
import { formatUnits, parseUnits, type Address } from "viem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { client, tokenAbi } from "../chain";
import { ADDRESSES, LAUNCH } from "../deployments";
import { amount as compact } from "../format";
import type { Launch } from "../launches";
import { readPrice, simulate, worse } from "../launch/quote";
import { routerAbi, ruleDenied } from "../launch/swap";
import { connect, margin, provider, retry } from "../launch/wallet";
import { Warnings } from "./warnings";
import { inText } from "../text";

const NATIVE = "0x0000000000000000000000000000000000000000";
// left in the wallet for gas when the whole balance is asked for
const GAS_KEPT = BigInt("100000000000000");
const hook = LAUNCH.RuleHook as Address;
const router = ADDRESSES.PoolSwapTest as Address;

/** the price moved past the tolerance between the quote and the signature */
class Moved extends Error {}
type Quote = { order: string; sqrtPrice: bigint; paid: bigint; got: bigint };

export function Order({ launch, warned }: { launch: Launch; warned: string[] }) {
  const [buy, setBuy] = useState(true);
  // a quick-buy link carries the amount; it is only typed in, the quote and the signature still need clicks
  const [text, setText] = useState(() => new URLSearchParams(window.location.search).get("buy")?.match(/^\d*\.?\d+$/)?.[0] ?? "");
  const [share, setShare] = useState(0);
  // the balance last read, for one side and account; `asked` numbers the reads so a late answer is dropped
  const held = useRef<{ key: string; balance: bigint }>(undefined);
  const asked = useRef(0);
  const [quoted, setQuoted] = useState<Quote>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const mine = { symbol: inText(launch.symbol), decimals: 18, address: launch.token };
  const theirs = { symbol: launch.quoteSymbol, decimals: launch.quoteDecimals, address: launch.quote };
  const [spend, get] = buy ? [theirs, mine] : [mine, theirs];
  const key = `${buy}:${text}`;
  const shown = quoted?.order === key ? quoted : undefined;
  const money = (v: bigint, unit: { symbol: string; decimals: number }) => `${compact(Number(formatUnits(v, unit.decimals)))} ${unit.symbol}`;
  const change = (next: () => void) => {
    next();
    setQuoted(undefined);
    setNote("");
    setError("");
  };

  // A share of what the wallet holds of the side being spent. Only a click may open the wallet: dragging the
  // slider uses an account that is already connected.
  async function take(percent: number, mayConnect: boolean) {
    setShare(percent);
    const turn = ++asked.current;
    try {
      let owner = ((await provider()?.request({ method: "eth_accounts" })) as Address[] | undefined)?.[0];
      if (!owner) {
        if (!mayConnect) return;
        owner = (await connect()).account.address;
      }
      const key = `${spend.address}:${owner}`;
      let balance = held.current?.key === key ? held.current.balance : undefined;
      if (balance === undefined) {
        balance = spend.address === NATIVE
          ? await client.getBalance({ address: owner })
          : await client.readContract({ address: spend.address, abi: tokenAbi, functionName: "balanceOf", args: [owner] });
      }
      // the side was switched, or the slider moved on, while this was being read
      if (turn !== asked.current) return;
      held.current = { key, balance };
      const usable = spend.address === NATIVE ? (balance > GAS_KEPT ? balance - GAS_KEPT : BigInt(0)) : balance;
      change(() => setText(formatUnits((usable * BigInt(percent)) / BigInt(100), spend.decimals)));
    } catch (e) {
      if (turn === asked.current) setError((e as Error).message.split("\n")[0]);
    }
  }

  async function run() {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const wallet = await connect();
      const from = wallet.account.address;
      const amount = parseUnits(text, spend.decimals);
      if (amount <= BigInt(0)) throw new Error("Enter an amount.");
      const order = { token: launch.token, quote: launch.quote, hook, poolId: launch.poolId, buy, amount, from };

      if (!shown) {
        const sqrtPrice = await readPrice(launch.poolId);
        const { paid, got } = await simulate(order, sqrtPrice);
        return setQuoted({ order: key, sqrtPrice, paid, got });
      }

      // the price limit is the shown quote's, so the pool cannot fill far from what was on screen
      const again = async () => {
        // a price already past the shown limit makes the pool revert, which is the same news
        const now = await simulate(order, shown.sqrtPrice).catch((e) => {
          if (ruleDenied(e)) throw e;
          return null;
        });
        if (!now || now.paid === BigInt(0) || worse(shown, now)) {
          const sqrtPrice = await readPrice(launch.poolId);
          const fresh = await simulate(order, sqrtPrice);
          setQuoted({ order: key, sqrtPrice, paid: fresh.paid, got: fresh.got });
          throw new Moved();
        }
        return now;
      };
      let now = await again();

      if (now.pay !== NATIVE) {
        const allowed = await client.readContract({ address: now.pay, abi: tokenAbi, functionName: "allowance", args: [from, router] });
        if (allowed < amount) {
          // exact amount, never unlimited
          const hash = await wallet.writeContract({ address: now.pay, abi: tokenAbi, functionName: "approve", args: [router, amount] });
          await client.waitForTransactionReceipt({ hash });
          now = await again();
        }
      }

      const call = { address: router, abi: routerAbi, functionName: "swap", args: now.args, value: now.pay === NATIVE ? amount : BigInt(0) } as const;
      // waits for a node that has not seen the approval yet
      const gas = await retry(() => client.estimateContractGas({ ...call, account: from }), 8, ruleDenied);
      const hash = await wallet.writeContract({ ...call, gas: margin(gas) });
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`The swap failed: ${hash}`);
      setQuoted(undefined);
      held.current = undefined;
      setNote(`Done: about ${money(now.got, get)} for ${money(now.paid, spend)}.`);
    } catch (e) {
      setError(
        e instanceof Moved
          ? "The price moved more than 5% since the figure you saw. Nothing was sent; check the new figure."
          : ruleDenied(e)
            ? "The rule refused this trade, for example a buy above the current cap."
            : (e as Error).message.split("\n").slice(0, 3).join(" "),
      );
    } finally {
      setBusy(false);
    }
  }

  let wanted = BigInt(0);
  try {
    wanted = parseUnits(text || "0", spend.decimals);
  } catch {}

  return (
    <form aria-label="Order" className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(); }}>
      <fieldset className="grid grid-cols-2 border">
        <legend className="sr-only">Direction</legend>
        {[true, false].map((side) => (
          <label key={String(side)} className={`relative py-2 text-center font-semibold ${buy === side ? (side ? "bg-proved text-background" : "bg-warn text-background") : "text-muted-foreground"}`}>
            <input type="radio" name="side" className="absolute inset-0 cursor-pointer opacity-0" checked={buy === side}
              onChange={() => change(() => { asked.current++; setBuy(side); setText(""); setShare(0); })} />
            {side ? "Buy" : "Sell"}
          </label>
        ))}
      </fieldset>

      <Warnings lines={warned} before="trade" />

      <label className="block text-xs text-muted-foreground">
        Amount (<bdi>{spend.symbol}</bdi>)
        <Input className="mt-1 text-right text-base tabular-nums text-foreground" inputMode="decimal" required value={text}
          onChange={(e) => change(() => { asked.current++; setText(e.target.value); setShare(0); })} />
      </label>
      <input type="range" min={0} max={100} step={5} value={share} aria-label="Share of balance" aria-valuetext={`${share}%`}
        className="w-full accent-primary" onChange={(e) => take(Number(e.target.value), false)} />
      <div className="grid grid-cols-4 gap-1">
        {[25, 50, 75, 100].map((p) => (
          <Button key={p} type="button" variant={share === p ? "secondary" : "outline"} size="sm" disabled={busy} onClick={() => take(p, true)}>{p}%</Button>
        ))}
      </div>

      {shown && (
        <div role="region" aria-label="Quote" className="border p-2 text-sm tabular-nums">
          <p className="flex justify-between gap-2"><span className="text-muted-foreground">You get about</span> <strong>{money(shown.got, get)}</strong></p>
          <p className="flex justify-between gap-2"><span className="text-muted-foreground">You pay</span> <span>{money(shown.paid, spend)}</span></p>
          {shown.paid < wanted && (
            <p className="mt-1 font-medium text-warn">Partial fill: only {money(shown.paid, spend)} of {money(wanted, spend)} would be spent, because the price limit stops there.</p>
          )}
        </div>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={busy || !text}>
        {shown ? `Confirm ${buy ? "buy" : "sell"}` : "Get quote"}
      </Button>
      <p className="text-xs text-muted-foreground">Rule fee included. Refused if the price moves over 5% from the quote.</p>
      {error && <p role="alert" className="break-words text-sm text-warn">{error}</p>}
      {note && <p role="status" className="break-words text-sm">{note}</p>}
    </form>
  );
}
