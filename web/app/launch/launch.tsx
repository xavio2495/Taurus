"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatUnits, parseAbi, parseUnits,
  type Address,
} from "viem";
import { card } from "../../../circuits/checker/card.js";
import { check } from "../../../circuits/checker/check.js";
import { fetchRule, fetchStatus } from "../../../circuits/checker/chain.js";
import { CHECK_RPCS, client, factoryAbi, tokenAbi } from "../chain";
import { ADDRESSES, EXPLORER, LAUNCH } from "../deployments";
import { Lines } from "../rule-card";
import { Bonds } from "./bonds";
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
const input = "mt-1 block w-full rounded border border-foreground/30 bg-background px-3 py-2";
const button = "rounded border border-foreground/40 px-4 py-2 font-medium disabled:opacity-50";
const red = "text-red-700 dark:text-red-400";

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
    });
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {error && <p role="alert" className={`mt-4 break-words ${red}`}>{error}</p>}
      {!info ? (
        !error && <p className="mt-4">Reading the launch…</p>
      ) : (
        <>
          <h1 className="mt-4 text-3xl font-semibold">
            {info.name} ({info.symbol})
          </h1>
          <p className="mt-1 break-all font-mono text-sm">
            <a className="underline" href={EXPLORER + info.token} target="_blank" rel="noopener noreferrer">{info.token}</a>
          </p>
          <p className="mt-1 text-sm">Launch #{String(id)}, priced in {info.quoteSymbol}.</p>
        </>
      )}

      <section className="mt-8" aria-live="polite">
        <h2 className="text-xl font-semibold">This token&apos;s trading rule</h2>
        {rule ? (
          <>
            <p className="mt-1 text-sm">
              Circuit #{rule.circuit}, read from the testnet processor; its bytes match the factory&apos;s record.
            </p>
            <Lines r={rule.r} sha={rule.sha} />
          </>
        ) : (
          !error && <p className="mt-2">Reading the netlist and checking every input in your browser…</p>
        )}
      </section>

      {/* the trade form only exists once the rule's lines are on screen above it */}
      {rule && id !== undefined && <Bonds launchId={id} circuitId={BigInt(rule.circuit)} r={rule.r} />}
      {rule && <Status />}
      {info && rule && <Trade info={info} warnings={warnings(rule.r)} />}
    </>
  );
}

// what around this launch could still change, which the rule check says nothing about
function Status() {
  const [parts, setParts] = useState<Awaited<ReturnType<typeof fetchStatus>> | "error">();
  useEffect(() => {
    within(fetchStatus(CHECK_RPCS, factory, ADDRESSES.RelayHub)).then(setParts, () => setParts("error"));
  }, []);
  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold">What can still change</h2>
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

const warnings = (r: Rule["r"]) => card(r).filter((l) => !l.ok).length;

function Trade({ info, warnings }: { info: Info; warnings: number }) {
  const [buy, setBuy] = useState(true);
  const [text, setText] = useState("");
  const [account, setAccount] = useState<Address>();
  const [phase, setPhase] = useState<number>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = BigInt(info.poolId) !== BigInt(0);

  const refresh = useCallback(async () => {
    if (!open) return;
    const pool = await client.readContract({ address: hook, abi: hookAbi, functionName: "pools", args: [info.poolId] });
    setPhase(pool[5]);
  }, [open, info.poolId]);
  useEffect(() => {
    const timer = setTimeout(() => refresh().catch(() => {}));
    return () => clearTimeout(timer);
  }, [refresh]);

  if (!open)
    return (
      <p className="mt-8">
        The pool is not open yet: this launch starts with a sealed auction.{" "}
        <a className="underline" href={`/auction?a=${info.auction}`}>Open the auction</a>.
      </p>
    );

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
      await refresh();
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
    <form className="mt-8 space-y-3" onSubmit={(e) => { e.preventDefault(); run(true); }}>
      <h2 className="text-xl font-semibold">Trade</h2>
      {phase !== undefined && <p className="text-sm">Rule state now: {phase}.</p>}
      {warnings > 0 && (
        <p role="alert" className={`font-medium ${red}`}>
          This rule has {warnings} warning{warnings > 1 ? "s" : ""} above. Read them before you trade.
        </p>
      )}
      <fieldset className="flex gap-4">
        <legend className="sr-only">Direction</legend>
        <label><input type="radio" checked={buy} onChange={() => { setBuy(true); setNote(""); }} /> Buy</label>
        <label><input type="radio" checked={!buy} onChange={() => { setBuy(false); setNote(""); }} /> Sell</label>
      </fieldset>
      <label className="block">
        Amount to spend ({spend.symbol})
        <input className={input} inputMode="decimal" required value={text} onChange={(e) => { setText(e.target.value); setNote(""); }} />
      </label>
      <div className="flex gap-3">
        <button type="button" className={button} disabled={busy || !text} onClick={() => run(false)}>Preview</button>
        <button className={button} disabled={busy || !text}>{buy ? "Buy" : "Sell"}</button>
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
