"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import {
  formatUnits, parseAbi, parseUnits,
  type Address,
} from "viem";
import { card } from "../../../circuits/checker/card.js";
import type { check } from "../../../circuits/checker/check.js";
import { checkRule } from "../check";
import { fetchRule, fetchStatus } from "../../../circuits/checker/chain.js";
import { CHECK_RPCS, client, factoryAbi, tokenAbi } from "../chain";
import { ADDRESSES, LAUNCH } from "../deployments";
import { Auction } from "../auction/auction";
import { readMetadata, type Metadata } from "../metadata";
import { Lines } from "../rule-card";
import { contractsCanChange } from "../badge";
import { Stamp } from "../stamp";
import { inText, ticker, tokenName } from "../text";
import { Bonds } from "./bonds";
import { History, Market } from "./market";
import { readPrice, simulate, worse } from "./quote";
import { routerAbi, ruleDenied } from "./swap";
import { connect, margin, retry, within } from "./wallet";

const NATIVE = "0x0000000000000000000000000000000000000000";
const TRADE_NOTE = "You see the figure before anything is signed. Uses the Uniswap v4 test router and refuses if the price moves more than 5%.";
/** the price moved past the tolerance between the quote and the signature */
class Moved extends Error {}
const factory = LAUNCH.LaunchFactory as Address;
const hook = LAUNCH.RuleHook as Address;
const router = ADDRESSES.PoolSwapTest as Address;
const hookAbi = parseAbi([
  "function pools(bytes32) view returns (uint256 circuitId, uint256 supply, uint256 volume, address launcher, uint64 openedAt, uint8 state, bool tokenIs0)",
]);
const red = "text-warn";

type Info = {
  token: Address; quote: Address; auction: Address; poolId: `0x${string}`; launcher: Address;
  name: string; symbol: string; quoteSymbol: string; quoteDecimals: number;
};
type Rule = { r: ReturnType<typeof check>; sha: string; circuit: string };

async function readInfo(id: bigint): Promise<Info> {
  const l = await client.readContract({ address: factory, abi: factoryAbi, functionName: "getLaunch", args: [id] });
  const read = (address: Address, functionName: "name" | "symbol") =>
    client.readContract({ address, abi: tokenAbi, functionName });
  const native = l.quote === NATIVE;
  const [name, symbol, quoteSymbol, quoteDecimals] = await Promise.all([
    read(l.token, "name"),
    read(l.token, "symbol"),
    native ? "OKB" : read(l.quote, "symbol"),
    native ? 18 : client.readContract({ address: l.quote, abi: tokenAbi, functionName: "decimals" }),
  ]);
  // the quote is one of the factory's own currencies; the token's two strings are the creator's
  return { ...l, name: tokenName(name), symbol: ticker(symbol), quoteSymbol: ticker(quoteSymbol), quoteDecimals };
}

async function readRule(id: bigint): Promise<Rule> {
  // throws if the bytes on the processor are not the ones the factory recorded
  const rule = await fetchRule(CHECK_RPCS, factory, id);
  return { r: await checkRule(rule.bytes), sha: rule.sha, circuit: String(rule.circuitId) };
}

export function Launch() {
  const [id, setId] = useState<bigint>();
  const [info, setInfo] = useState<Info>();
  const [rule, setRule] = useState<Rule>();
  const [error, setError] = useState("");
  const [metadata, setMetadata] = useState<Metadata | null>(null);
  const [canChange, setCanChange] = useState<boolean | null>();

  // read in the browser so the page stays a static file
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("id") ?? "";
    const timer = setTimeout(() => {
      if (!/^\d+$/.test(raw)) return setError("No launch id in the address. Pick a launch from the list.");
      const n = BigInt(raw);
      setId(n);
      const fail = (what: string) => (e: Error) => setError(`${what}: ${e.message.split("\n")[0]}`);
      const refused = (e: Error) =>
        /rule schema's shape/.test(e.message)
          ? setError(`Refused: this rule's pin counts don't match the schema, so nothing about it is proved and trading is not offered here. (${e.message})`)
          : fail("The rule was not checked, so trading is not offered here")(e);
      // the creator's text arrives with the header, so nothing below it moves later
      const late = new Promise<null>((done) => setTimeout(done, 700, null));
      within(Promise.all([readInfo(n), Promise.race([readMetadata(n), late])])).then(([found, text]) => {
        setMetadata(text);
        setInfo(found);
        readMetadata(n).then(setMetadata);
      }, fail("Could not read this launch"));
      within(readRule(n)).then(setRule, refused);
      contractsCanChange().then(setCanChange);
    });
    return () => clearTimeout(timer);
  }, []);

  const lines = rule ? card(rule.r).filter((l) => !l.ok).map((l) => l.text) : [];
  const warned = canChange ? ["The code around this rule can still be changed (see What can still change).", ...lines] : lines;

  return (
    <>
      {error && <p role="alert" className={`mb-4 break-words ${red}`}>{error}</p>}
      {!info ? (
        !error && <p>Reading the token…</p>
      ) : (
        <Market id={id!} info={info} metadata={metadata}>
          {(market) => (
            <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
              <div className="min-w-0 space-y-6 lg:col-start-2 lg:row-start-1">
                {rule ? <Trade info={info} warned={warned} /> : !error && (
                  // the same size as the form; its fine print is painted at once, as it never changes
                  <div className="space-y-3 border p-4">
                    <Skeleton className="h-44" />
                    {BigInt(info.poolId) !== BigInt(0) && <p className="text-sm opacity-70">{TRADE_NOTE}</p>}
                  </div>
                )}
                <section aria-live="polite" className="border p-4">
                  <h2 className="text-lg font-semibold">This token&apos;s trading rule</h2>
                  {rule ? (
                    // open when there is something to read before buying
                    <details open={warned.length > 0}>
                      <summary className="mt-2 flex cursor-pointer flex-wrap items-center gap-2">
                        <Stamp warnings={lines.length} canChange={canChange} /> <span className="text-sm underline">See every line</span>
                      </summary>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Circuit #{rule.circuit}, read from the testnet processor; its bytes match the factory&apos;s record.
                      </p>
                      <Lines r={rule.r} sha={rule.sha} />
                      <RuleState poolId={info.poolId} />
                    </details>
                  ) : (
                    !error && <p className="mt-2 min-h-12">Reading the netlist and checking every input in your browser…</p>
                  )}
                </section>
                {rule && id !== undefined && <Bonds launchId={id} circuitId={BigInt(rule.circuit)} r={rule.r} />}
                {rule && <Status />}
              </div>
              <div className={`min-w-0 space-y-6 lg:col-start-1 lg:row-start-1 ${BigInt(info.poolId) === BigInt(0) ? "max-lg:-order-1" : ""}`}>
                {/* until the pool opens, the auction is the page */}
                {BigInt(info.poolId) === BigInt(0) ? <Auction key={info.auction} auction={info.auction} /> : <History info={info} market={market} />}
              </div>
            </div>
          )}
        </Market>
      )}
    </>
  );
}

// the latch bits the rule has reached in this pool
function RuleState({ poolId }: { poolId: `0x${string}` }) {
  const [state, setState] = useState<number>();
  useEffect(() => {
    if (BigInt(poolId) === BigInt(0)) return;
    client.readContract({ address: hook, abi: hookAbi, functionName: "pools", args: [poolId] }).then((p) => setState(p[5]), () => {});
  }, [poolId]);
  return state === undefined ? null : <p className="mt-1 text-xs text-muted-foreground">Rule state in this pool now: {state}.</p>;
}

// what around this launch could still change, which the rule check says nothing about
function Status() {
  const [parts, setParts] = useState<Awaited<ReturnType<typeof fetchStatus>> | "error">();
  useEffect(() => {
    within(fetchStatus(CHECK_RPCS, factory, ADDRESSES.RelayHub)).then(setParts, () => setParts("error"));
  }, []);
  return (
    <section className="border p-4">
      <h2 className="text-lg font-semibold">What can still change</h2>
      {!parts && <p className="mt-2">Reading the contracts around this launch…</p>}
      {parts === "error" && <p className={`mt-2 ${red}`}>Could not read this, so assume it can change.</p>}
      <ul className="mt-2 space-y-1 text-sm">
        {Array.isArray(parts) &&
          parts.map((p) => (
            <li key={p.name} className={`break-words ${p.warn ? red : ""}`}>
              <strong>{p.warn ? "Warning: " : ""}{p.name}:</strong> {p.text}
            </li>
          ))}
      </ul>
    </section>
  );
}

type Quote = { order: string; sqrtPrice: bigint; paid: bigint; got: bigint };

function Trade({ info, warned }: { info: Info; warned: string[] }) {
  const [buy, setBuy] = useState(true);
  // a quick-buy link carries the amount; it is only typed in, the quote and the signature still need clicks
  const [text, setText] = useState(() => new URLSearchParams(window.location.search).get("buy")?.match(/^\d*\.?\d+$/)?.[0] ?? "");
  const [account, setAccount] = useState<Address>();
  const [quoted, setQuoted] = useState<Quote>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = BigInt(info.poolId) !== BigInt(0);

  if (!open) return <p className="border p-4">The pool is not open yet: this token starts with a sealed auction.</p>;

  const mine = { symbol: inText(info.symbol), decimals: 18 };
  const theirs = { symbol: info.quoteSymbol, decimals: info.quoteDecimals };
  const [spend, get] = buy ? [theirs, mine] : [mine, theirs];
  const key = `${buy}:${text}`;
  const shown = quoted?.order === key ? quoted : undefined;
  const money = (v: bigint, unit: { symbol: string; decimals: number }) => `${formatUnits(v, unit.decimals)} ${unit.symbol}`;
  const change = (next: () => void) => {
    next();
    setQuoted(undefined);
    setNote("");
    setError("");
  };

  // first click: read what the trade would do and show it. Second click: sign exactly that.
  async function run() {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const wallet = await connect();
      const from = wallet.account.address;
      setAccount(from);
      const amount = parseUnits(text, spend.decimals);
      if (amount <= BigInt(0)) throw new Error("Enter an amount.");
      const order = { token: info.token, quote: info.quote, hook, poolId: info.poolId, buy, amount, from };

      if (!shown) {
        const sqrtPrice = await readPrice(info.poolId);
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
          const sqrtPrice = await readPrice(info.poolId);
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
      setNote(`Done, about ${money(now.got, get)} for ${money(now.paid, spend)}, after the rule's fee. Transaction ${hash}`);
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
    <form className="space-y-3 border p-4" onSubmit={(e) => { e.preventDefault(); run(); }}>
      <h2 className="text-lg font-semibold">Trade</h2>
      {warned.length > 0 && (
        <div role="alert" className={`font-medium ${red}`}>
          <p>This rule has {warned.length} warning{warned.length > 1 ? "s" : ""}. Read before you trade:</p>
          <ul className="list-disc pl-5 text-sm">
            {warned.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      <fieldset className="flex gap-4">
        <legend className="sr-only">Direction</legend>
        <label><input type="radio" checked={buy} onChange={() => change(() => setBuy(true))} /> Buy</label>
        <label><input type="radio" checked={!buy} onChange={() => change(() => setBuy(false))} /> Sell</label>
      </fieldset>
      <label className="block">
        Amount to spend (<bdi>{spend.symbol}</bdi>)
        <Input inputMode="decimal" required value={text} onChange={(e) => change(() => setText(e.target.value))} />
      </label>
      {shown && (
        <div role="region" aria-label="Quote" className="border p-3 text-sm">
          <p className="text-base font-semibold break-words">You get about {money(shown.got, get)}</p>
          <p className="break-words">for {money(shown.paid, spend)}, after the rule&apos;s fee.</p>
          {shown.paid < wanted && (
            <p className={`mt-1 font-medium ${red}`}>
              Partial fill: only {money(shown.paid, spend)} of {money(wanted, spend)} would be spent, because the price limit stops there.
            </p>
          )}
        </div>
      )}
      <Button type="submit" size="lg" disabled={busy || !text}>
        {shown ? `Confirm ${buy ? "buy" : "sell"}` : buy ? "Buy" : "Sell"}
      </Button>
      <p className="text-sm opacity-70">
        {TRADE_NOTE}
        {account && ` Wallet ${account.slice(0, 6)}…${account.slice(-4)}.`}
      </p>
      {error && <p role="alert" className={`break-words ${red}`}>{error}</p>}
      {note && <p role="status" className="break-words">{note}</p>}
    </form>
  );
}
