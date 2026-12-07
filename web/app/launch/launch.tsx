"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEffect, useState } from "react";
import {
  formatUnits, parseAbi, parseUnits,
  type Address,
} from "viem";
import { card } from "../../../circuits/checker/card.js";
import { check } from "../../../circuits/checker/check.js";
import { fetchRule, fetchStatus } from "../../../circuits/checker/chain.js";
import { CHECK_RPCS, client, factoryAbi, tokenAbi } from "../chain";
import { ADDRESSES, LAUNCH } from "../deployments";
import { Auction } from "../auction/auction";
import { readMetadata, type Metadata } from "../metadata";
import { Lines } from "../rule-card";
import { Stamp } from "../stamp";
import { Bonds } from "./bonds";
import { History, Market } from "./market";
import { deltas, routerAbi, ruleDenied, swapArgs } from "./swap";
import { connect, margin, retry, within } from "./wallet";

const NATIVE = "0x0000000000000000000000000000000000000000";
const factory = LAUNCH.LaunchFactory as Address;
const hook = LAUNCH.RuleHook as Address;
const router = ADDRESSES.PoolSwapTest as Address;
const stateViewAbi = parseAbi(["function getSlot0(bytes32) view returns (uint160, int24, uint24, uint24)"]);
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
  return { ...l, name, symbol, quoteSymbol, quoteDecimals };
}

async function readRule(id: bigint): Promise<Rule> {
  // throws if the bytes on the processor are not the ones the factory recorded
  const rule = await fetchRule(CHECK_RPCS, factory, id);
  return { r: check(rule.bytes), sha: rule.sha, circuit: String(rule.circuitId) };
}

export function Launch() {
  const [id, setId] = useState<bigint>();
  const [info, setInfo] = useState<Info>();
  const [rule, setRule] = useState<Rule>();
  const [error, setError] = useState("");
  const [metadata, setMetadata] = useState<Metadata | null>(null);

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
      within(readInfo(n)).then(setInfo, fail("Could not read this launch"));
      within(readRule(n)).then(setRule, refused);
      readMetadata(n).then(setMetadata);
    });
    return () => clearTimeout(timer);
  }, []);

  const warned = rule ? card(rule.r).filter((l) => !l.ok).map((l) => l.text) : [];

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
                {rule && <Trade info={info} warned={warned} />}
                <section aria-live="polite" className="border p-4">
                  <h2 className="text-lg font-semibold">This token&apos;s trading rule</h2>
                  {rule ? (
                    // open when there is something to read before buying
                    <details open={warned.length > 0}>
                      <summary className="mt-2 flex cursor-pointer flex-wrap items-center gap-2">
                        <Stamp warnings={warned.length} /> <span className="text-sm underline">See every line</span>
                      </summary>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Circuit #{rule.circuit}, read from the testnet processor; its bytes match the factory&apos;s record.
                      </p>
                      <Lines r={rule.r} sha={rule.sha} />
                      <RuleState poolId={info.poolId} />
                    </details>
                  ) : (
                    !error && <p className="mt-2">Reading the netlist and checking every input in your browser…</p>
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

function Trade({ info, warned }: { info: Info; warned: string[] }) {
  const [buy, setBuy] = useState(true);
  const [text, setText] = useState("");
  const [account, setAccount] = useState<Address>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = BigInt(info.poolId) !== BigInt(0);

  if (!open) return <p className="border p-4">The pool is not open yet: this token starts with a sealed auction.</p>;

  const spend = buy ? { symbol: info.quoteSymbol, decimals: info.quoteDecimals } : { symbol: info.symbol, decimals: 18 };
  const get = buy ? { symbol: info.symbol, decimals: 18 } : { symbol: info.quoteSymbol, decimals: info.quoteDecimals };

  async function run(send: boolean) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const wallet = await connect();
      const from = wallet.account.address;
      setAccount(from);

      const amount = parseUnits(text, spend.decimals);
      if (amount <= BigInt(0)) throw new Error("Enter an amount.");
      const [sqrtPrice] = await client.readContract({
        address: ADDRESSES.StateView as Address, abi: stateViewAbi, functionName: "getSlot0", args: [info.poolId],
      });
      const { args, zeroForOne } = swapArgs(info.token, info.quote, hook, buy, amount, sqrtPrice);
      const pay = buy ? info.quote : info.token;
      const value = pay === NATIVE ? amount : BigInt(0);

      let approved = false;
      if (pay !== NATIVE) {
        const allowed = await client.readContract({ address: pay, abi: tokenAbi, functionName: "allowance", args: [from, router] });
        if (allowed < amount) {
          // exact amount, never unlimited
          const hash = await wallet.writeContract({ address: pay, abi: tokenAbi, functionName: "approve", args: [router, amount] });
          await client.waitForTransactionReceipt({ hash });
          approved = true;
        }
      }

      const call = { address: router, abi: routerAbi, functionName: "swap", args, value, account: from } as const;
      const [result, gas] = await retry(
        async () => [(await client.simulateContract(call)).result, await client.estimateContractGas(call)] as const,
        approved ? 8 : 1,
        ruleDenied,
      );
      const d = deltas(result);
      const [paid, got] = zeroForOne ? [-d.amount0, d.amount1] : [-d.amount1, d.amount0];
      const outcome = `${formatUnits(got, get.decimals)} ${get.symbol} for ${formatUnits(paid, spend.decimals)} ${spend.symbol}, after the rule's fee`;
      if (!send) return setNote(`Right now you would get ${outcome}.`);

      const hash = await wallet.writeContract({ ...call, account: wallet.account, gas: margin(gas) });
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`The swap failed: ${hash}`);
      setNote(`Done, about ${outcome}. Transaction ${hash}`);
    } catch (e) {
      setError(
        ruleDenied(e)
          ? "The rule refused this trade, for example a buy above the current cap."
          : (e as Error).message.split("\n").slice(0, 3).join(" "),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3 border p-4" onSubmit={(e) => { e.preventDefault(); run(true); }}>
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
        <label><input type="radio" checked={buy} onChange={() => { setBuy(true); setNote(""); }} /> Buy</label>
        <label><input type="radio" checked={!buy} onChange={() => { setBuy(false); setNote(""); }} /> Sell</label>
      </fieldset>
      <label className="block">
        Amount to spend ({spend.symbol})
        <Input  inputMode="decimal" required value={text} onChange={(e) => { setText(e.target.value); setNote(""); }} />
      </label>
      <div className="flex gap-3">
        <Button type="button" size="lg" variant="outline" disabled={busy || !text} onClick={() => run(false)}>Preview</Button>
        <Button type="submit" size="lg" disabled={busy || !text}>{buy ? "Buy" : "Sell"}</Button>
      </div>
      <p className="text-sm opacity-70">
        Uses the Uniswap v4 test router and stops if the pool price moves more than 5%.
        {account && ` Wallet ${account.slice(0, 6)}…${account.slice(-4)}.`}
      </p>
      {error && <p role="alert" className={`break-words ${red}`}>{error}</p>}
      {note && <p role="status" className="break-words">{note}</p>}
    </form>
  );
}
