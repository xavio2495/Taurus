"use client";

// The trade card, as a converter: what you pay above, what you get below. The first press quotes, the second
// signs exactly that.
import { useRef, useState } from "react";
import { formatUnits, parseAbi, parseUnits, type Address } from "viem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FEE_BPS, encode } from "../../../circuits/rules/schema.js";
import { client, tokenAbi } from "../chain";
import { ADDRESSES, LAUNCH } from "../deployments";
import { amount as compact } from "../format";
import type { Launch } from "../launches";
import { readPrice, simulate, worse } from "../launch/quote";
import { routerAbi, ruleDenied } from "../launch/swap";
import { connect, margin, retry, useAccount } from "../launch/wallet";
import { digits } from "./digits";
import { Warnings } from "./warnings";
import { inText } from "../text";

const NATIVE = "0x0000000000000000000000000000000000000000";
// left in the wallet for gas when the whole balance is asked for
const GAS_KEPT = BigInt("100000000000000");
const hook = LAUNCH.RuleHook as Address;
const router = ADDRESSES.PoolSwapTest as Address;

/** the price moved past the tolerance between the quote and the signature */
class Moved extends Error {}
type Quote = { order: string; sqrtPrice: bigint; paid: bigint; got: bigint; fee?: number };

const stepAbi = parseAbi(["function step(uint256, bytes, bytes) view returns (bytes, bytes)"]);
const poolsAbi = parseAbi([
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
]);
const hex = (n: number) => `0x${n.toString(16).padStart(2, "0")}` as const;

/** The fee in basis points the rule's circuit picks for a swap of `tokens`, asked of the processor itself. */
async function ruleFee(poolId: `0x${string}`, buy: boolean, tokens: bigint) {
  const [pool, block] = await Promise.all([
    client.readContract({ address: hook, abi: poolsAbi, functionName: "pools", args: [poolId] }),
    client.getBlock(),
  ]);
  const [circuitId, supply, volume, , openedAt, state] = pool;
  const x = encode({ isSell: !buy, amount: tokens, age: Number(block.timestamp - openedAt), volume, supply });
  const [, out] = await client.readContract({
    address: ADDRESSES.Processor as Address, abi: stepAbi, functionName: "step",
    args: [circuitId, hex(state), `0x${[x, x >> 8, x >> 16].map((v) => hex(v & 255).slice(2)).join("")}`],
  });
  return FEE_BPS[(parseInt(out.slice(2, 4), 16) >> 1) & 7];
}

export function Order({ launch, warned }: { launch: Launch; warned: string[] }) {
  const [buy, setBuy] = useState(true);
  // a quick-buy link carries the amount; it is only typed in, the quote and the signature still need clicks
  const [text, setText] = useState(() => new URLSearchParams(window.location.search).get("buy")?.match(/^\d*\.?\d+$/)?.[0] ?? "");
  const [share, setShare] = useState(0);
  // the balance last read, for one side and account; `asked` numbers the reads so a late answer is dropped
  const held = useRef<{ key: string; balance: bigint }>(undefined);
  const asked = useRef(0);
  const account = useAccount();
  // what a chip took, to the last unit; the field shows it cut short. Typing replaces it.
  const [exact, setExact] = useState<bigint>();
  const [quoted, setQuoted] = useState<Quote>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const mine = { symbol: inText(launch.symbol), decimals: 18, address: launch.token };
  const theirs = { symbol: launch.quoteSymbol, decimals: launch.quoteDecimals, address: launch.quote };
  const [spend, get] = buy ? [theirs, mine] : [mine, theirs];
  const key = `${buy}:${text}:${exact}`;
  const shown = quoted?.order === key ? quoted : undefined;
  const money = (v: bigint, unit: { symbol: string; decimals: number }) => `${compact(Number(formatUnits(v, unit.decimals)))} ${unit.symbol}`;
  const change = (next: () => void) => {
    next();
    setQuoted(undefined);
    setNote("");
    setError("");
  };

  // a share of what the wallet holds of the side being spent
  async function take(percent: number) {
    setShare(percent);
    const turn = ++asked.current;
    try {
      const owner = account ?? (await connect()).account.address;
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
      const part = (usable * BigInt(percent)) / BigInt(100);
      change(() => { setExact(part); setText(digits(formatUnits(part, spend.decimals))); });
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
      const amount = exact ?? parseUnits(text, spend.decimals);
      if (amount <= BigInt(0)) throw new Error("Enter an amount.");
      const order = { token: launch.token, quote: launch.quote, hook, poolId: launch.poolId, buy, amount, from };

      if (!shown) {
        const sqrtPrice = await readPrice(launch.poolId);
        const { paid, got } = await simulate(order, sqrtPrice);
        // the fee line is a convenience: a quote stands without it
        const fee = await ruleFee(launch.poolId, buy, buy ? got : paid).catch(() => undefined);
        return setQuoted({ order: key, sqrtPrice, paid, got, fee });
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
    wanted = exact ?? parseUnits(text || "0", spend.decimals);
  } catch {}

  const entry = shown && shown.paid > BigInt(0) && shown.got > BigInt(0)
    ? Number(formatUnits(buy ? shown.paid : shown.got, theirs.decimals)) / Number(formatUnits(buy ? shown.got : shown.paid, mine.decimals))
    : undefined;
  const chip = (symbol: string) => <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-semibold"><bdi>{symbol}</bdi></span>;
  const row = (label: string, value: string) => (
    <p className="flex justify-between gap-2 text-sm"><span className="text-muted-foreground">{label}</span><span className="tabular-nums">{value}</span></p>
  );

  return (
    <form aria-label="Order" className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(); }}>
      <fieldset className="grid grid-cols-2 rounded-lg bg-muted p-1">
        <legend className="sr-only">Direction</legend>
        {[true, false].map((side) => (
          <label key={String(side)} className={`relative rounded-md py-1.5 text-center text-sm font-semibold ${buy === side ? `bg-background ${side ? "text-proved" : "text-warn"}` : "text-muted-foreground"}`}>
            <input type="radio" name="side" className="absolute inset-0 cursor-pointer opacity-0" checked={buy === side}
              onChange={() => change(() => { asked.current++; setBuy(side); setText(""); setExact(undefined); setShare(0); })} />
            {side ? "Buy" : "Sell"}
          </label>
        ))}
      </fieldset>

      <Warnings lines={warned} before="trade" />

      <div className="space-y-2">
        <div className="flex items-center gap-2 rounded-lg border p-2">
          <Input className="border-0 bg-transparent text-lg tabular-nums shadow-none dark:bg-transparent" inputMode="decimal" required placeholder="0" value={text}
            aria-label={`Amount (${spend.symbol})`} onChange={(e) => change(() => { asked.current++; setText(e.target.value); setExact(undefined); setShare(0); })} />
          {chip(spend.symbol)}
        </div>
        <div className="flex items-center gap-2 rounded-lg border p-2">
          <output aria-label={`You get (${get.symbol})`} className="min-w-0 grow truncate px-3 text-lg tabular-nums">
            {shown ? compact(Number(formatUnits(shown.got, get.decimals))) : <span className="text-muted-foreground">0</span>}
          </output>
          {chip(get.symbol)}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {[25, 50, 75, 100].map((p) => (
          <Button key={p} type="button" variant="outline" size="sm" aria-pressed={share === p} disabled={busy} onClick={() => take(p)}>{p}%</Button>
        ))}
      </div>

      <div role={shown ? "region" : undefined} aria-label={shown ? "Quote" : undefined} className="space-y-1">
        {row("Entry price", entry ? `${compact(entry)} ${theirs.symbol}` : "—")}
        {row("Rule fee", shown?.fee === undefined ? "—" : `${shown.fee / 100}%`)}
        {shown && shown.paid < wanted && (
          <p className="text-sm font-medium text-warn">Partial fill: only {money(shown.paid, spend)} of {money(wanted, spend)} would be spent, because the price limit stops there.</p>
        )}
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={busy || !text}>
        {shown ? `Confirm ${buy ? "buy" : "sell"}` : "Get quote"}
      </Button>
      <p className="text-xs text-muted-foreground">Filled within 5% of your quote.</p>
      {error && <p role="alert" className="break-words text-sm text-warn">{error}</p>}
      {note && <p role="status" className="break-words text-sm">{note}</p>}
    </form>
  );
}
