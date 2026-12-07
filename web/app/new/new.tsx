"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  bytesToHex, formatUnits, hexToBytes, keccak256, parseAbi, parseEther, parseUnits, toBytes,
  type Address, type Hex,
} from "viem";
import { check } from "../../../circuits/checker/check.js";
import { N_IN, N_OUT } from "../../../circuits/rules/schema.js";
import { client, processorAbi } from "../chain";
import { ADDRESSES, LAUNCH } from "../deployments";
import { Lines } from "../rule-card";
import { connect, send } from "../launch/wallet";
import { MAX_RECORDS, auctionParams, provedClaims, ruleBytes, startTick, type AuctionForm } from "./params";

const factory = LAUNCH.LaunchFactory as Address;
const processor = ADDRESSES.Processor as Address;
const bondContract = LAUNCH.LaunchBond as Address;
const NATIVE = "0x0000000000000000000000000000000000000000";

const tapeAbi = parseAbi(["function tapeout(bytes netlist, uint32 nIn, uint32 nOut) returns (uint256)", "function nextId() view returns (uint256)"]);
const launchAbi = parseAbi([
  "struct AuctionParams { uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
  "function launch(string name, string symbol, uint256 supply, uint256 circuitId, address quote, int24 startTick) returns (uint256, address)",
  "function launchWithAuction(string name, string symbol, uint256 supply, uint256 circuitId, address quote, AuctionParams params) returns (uint256, address, address)",
  "error BadSupply()", "error BadRule()", "error BadPrice()", "error BadSchedule()", "error BadQuote()", "error BadConfig()",
]);
const postAbi = parseAbi(["function post(uint256 launchId, uint8 kind, uint16 param, address currency, uint256 amount) payable returns (uint256)"]);
const LAUNCHED = keccak256(toBytes("Launched(uint256,address,address,address,uint256,bytes32)"));
const TAPED = keccak256(toBytes("TapedOut(uint256,address)"));

const REFUSALS: Record<string, string> = {
  BadSupply: "The factory refused the supply.",
  BadRule: "The factory refused the rule circuit.",
  BadPrice: "The factory refused the prices: the auction's price range would not fit the pool. Try a price step closer to the tokens per lot.",
  BadSchedule: "The factory refused the schedule.",
  BadQuote: "The factory does not accept that currency.",
  BadConfig: "The auction refused these settings.",
};

const input = "mt-1 block w-full rounded border border-foreground/30 bg-background px-3 py-2";
const button = "rounded border border-foreground/40 px-4 py-2 font-medium disabled:opacity-50";
const red = "text-red-700 dark:text-red-400";

const AUCTION_FIELDS: [name: keyof AuctionForm, label: string, value: string][] = [
  ["lots", "Lots for sale (1 to 4095)", "1000"],
  ["lotSize", "Tokens per lot", "1000"],
  ["priceStep", "Price step, per lot", "0.000001"],
  ["reserve", "Reserve price, per lot", "0.00001"],
  ["minDeposit", "Minimum deposit", "0.0001"],
  ["forfeitPercent", "Share lost by an unrevealed bid, % (5 to 10)", "10"],
  ["biddingMinutes", "Bidding lasts, minutes (at least 5)", "60"],
  ["proofMinutes", "Time for the proof, minutes (10 to 1440)", "60"],
  ["revealHours", "Reveal window if no proof, hours (at least 24)", "24"],
  ["settleHours", "Then anyone can settle, hours (at least 24)", "24"],
];

type Checked = { bytes: Uint8Array<ArrayBuffer>; r: ReturnType<typeof check>; sha: string };

async function inspect(bytes: Uint8Array<ArrayBuffer>): Promise<Checked> {
  const r = check(bytes); // throws on anything the schema cannot run
  if (r.nand + r.latches > MAX_RECORDS) throw new Error(`The factory takes at most ${MAX_RECORDS} gates; this rule has ${r.nand + r.latches}.`);
  const sha = bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).slice(2);
  return { bytes, r, sha };
}

// a circuit that already holds exactly these bytes under the schema's shape
async function findCircuit(rule: Checked): Promise<bigint | null> {
  const last = await client.readContract({ address: processor, abi: tapeAbi, functionName: "nextId" });
  const hex = bytesToHex(rule.bytes);
  const records = rule.r.nand + rule.r.latches;
  // shortcut: reads every circuit's shape, use an index of TapedOut events once there are many
  for (let id = last; id >= BigInt(1); id--) {
    const read = { address: processor, abi: processorAbi, args: [id] } as const;
    const [nIn, nOut, , gates] = await client.readContract({ ...read, functionName: "circuitInfo" });
    if (nIn !== N_IN || nOut !== N_OUT || gates !== records) continue;
    if ((await client.readContract({ ...read, functionName: "netlist" })) === hex) return id;
  }
  return null;
}

export function NewLaunch({ honest }: { honest: string }) {
  const [rule, setRule] = useState<Checked>();
  const [ruleError, setRuleError] = useState("");
  const [existing, setExisting] = useState<bigint | null>();
  const [withAuction, setWithAuction] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: bigint }>();

  async function pick(bytes: () => Promise<Uint8Array<ArrayBuffer>>) {
    setRule(undefined);
    setExisting(undefined);
    setRuleError("");
    try {
      const checked = await inspect(await bytes());
      setRule(checked);
      setExisting(await findCircuit(checked).catch(() => undefined));
    } catch (e) {
      setRuleError(`Refused: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  const example = () => pick(async () => hexToBytes(`0x${honest}`) as Uint8Array<ArrayBuffer>);
  useEffect(() => {
    const timer = setTimeout(example);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the example rule
  }, []);

  async function submit(form: FormData) {
    if (!rule) return;
    setBusy(true);
    setError("");
    try {
      const text = (name: string) => String(form.get(name) ?? "").trim();
      const supply = parseUnits(text("supply"), 18);
      const quote = (withAuction ? text("quote") : NATIVE) as Address;
      const decimals = quote === NATIVE ? 18 : 6;
      const claims = provedClaims(rule.r);
      const bonds = claims.flatMap((c, i) => {
        const amount = text(`bond${i}`);
        return amount && Number(amount) > 0 ? [{ ...c, amount: parseEther(amount) }] : [];
      });
      // every input is checked before the first transaction
      const params = () =>
        auctionParams(
          Object.fromEntries(AUCTION_FIELDS.map(([n]) => [n, text(n)])) as AuctionForm,
          supply, decimals, Math.floor(Date.now() / 1000),
        );
      if (withAuction) params();
      const tick = withAuction ? 0 : startTick(Number(text("price")));

      const wallet = await connect();
      setStatus("Looking for the rule on the processor…");
      let circuit = await findCircuit(rule);
      if (circuit === null) {
        setStatus("Taping out the rule: confirm in your wallet…");
        const receipt = await send(wallet, {
          address: processor, abi: tapeAbi, functionName: "tapeout", args: [bytesToHex(rule.bytes), N_IN, N_OUT],
        });
        const log = receipt.logs.find((l) => l.address.toLowerCase() === processor.toLowerCase() && l.topics[0] === TAPED)!;
        circuit = BigInt(log.topics[1]!);
        setExisting(circuit);
      }

      setStatus("Launching: confirm in your wallet…");
      const base = [text("name"), text("symbol"), supply, circuit, quote] as const;
      const call = withAuction
        ? { address: factory, abi: launchAbi, functionName: "launchWithAuction", args: [...base, params()] }
        : { address: factory, abi: launchAbi, functionName: "launch", args: [...base, tick] };
      const receipt = await send(wallet, call);
      const log = receipt.logs.find((l) => l.address.toLowerCase() === factory.toLowerCase() && l.topics[0] === LAUNCHED)!;
      const id = BigInt(log.topics[1] as Hex);
      setDone({ id });

      for (const [i, b] of bonds.entries()) {
        setStatus(`Bond ${i + 1} of ${bonds.length}, ${formatUnits(b.amount, 18)} OKB: confirm in your wallet…`);
        await send(wallet, {
          address: bondContract, abi: postAbi, functionName: "post", args: [id, b.kind, b.param, NATIVE, b.amount], value: b.amount,
        });
      }
      setStatus(`Launched #${id} with rule circuit #${circuit}${bonds.length ? ` and ${bonds.length} bond${bonds.length > 1 ? "s" : ""}` : ""}.`);
    } catch (e) {
      const message = (e as Error).message;
      const refusal = Object.keys(REFUSALS).find((name) => message.includes(`${name}()`));
      setStatus("");
      setError(refusal ? REFUSALS[refusal] : message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  return (
    <form className="mt-6 space-y-8" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">1. The trading rule</h2>
        <button type="button" className={button} onClick={example}>Use the honest example</button>
        <label className="block">
          Or upload netlist bytes (.hex or .bin)
          <input
            type="file" accept=".hex,.bin" className={input}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) pick(async () => ruleBytes(new Uint8Array(await file.arrayBuffer())) as Uint8Array<ArrayBuffer>);
            }}
          />
        </label>
        <p className="text-sm">Rules are limited to {MAX_RECORDS.toLocaleString("en-US")} gates, so a rule always fits in one tape-out transaction.</p>
        {ruleError && <p role="alert" className={`break-words ${red}`}>{ruleError}</p>}
      </section>

      <section aria-live="polite">
        <h2 className="text-xl font-semibold">2. What buyers will see</h2>
        {!rule ? (
          !ruleError && <p className="mt-2">Checking every input in your browser…</p>
        ) : (
          <>
            <Lines r={rule.r} sha={rule.sha} />
            <p className="mt-2 text-sm">
              {existing === undefined ? "Looking for it on the processor…"
                : existing === null ? "Not on the processor yet: launching will tape it out first."
                : `Already taped out as circuit #${existing}; it will be reused.`}
            </p>
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">3. The token</h2>
        <label className="block">Name<input name="name" className={input} required maxLength={40} /></label>
        <label className="block">Symbol<input name="symbol" className={input} required maxLength={11} /></label>
        <label className="block">Total supply<input name="supply" className={input} inputMode="decimal" defaultValue="1000000000" required /></label>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-1">How it opens</legend>
          <label><input type="radio" name="open" checked={!withAuction} onChange={() => setWithAuction(false)} /> Pool only</label>
          <label><input type="radio" name="open" checked={withAuction} onChange={() => setWithAuction(true)} /> Sealed opening auction</label>
        </fieldset>
        <p className="text-sm">Pool-only launches are priced in OKB. An opening auction can also be priced in test USDT0.</p>
        {!withAuction ? (
          <label className="block">Starting price: tokens per 1 OKB<input name="price" className={input} inputMode="decimal" defaultValue="1000000" required /></label>
        ) : (
          <>
            <label className="block">
              Priced in
              <select name="quote" className={input}>
                <option value={NATIVE}>OKB</option>
                <option value={ADDRESSES.TestUSDT0}>Test USDT0</option>
              </select>
            </label>
            {AUCTION_FIELDS.map(([name, label, value]) => (
              <label key={name} className="block">{label}<input name={name} className={input} inputMode="decimal" defaultValue={value} required /></label>
            ))}
          </>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">4. Bonds (optional)</h2>
        <p className="text-sm">
          Put OKB behind a line the checker proved. Anyone who breaks it takes half and half is burned; otherwise you get it back after the window.
        </p>
        {rule && provedClaims(rule.r).map((c, i) => (
          <label key={`${rule.sha}${c.kind}`} className="block">
            “{c.text}” — OKB to bond
            <input name={`bond${i}`} className={input} inputMode="decimal" placeholder="0" />
          </label>
        ))}
      </section>

      <button className={button} disabled={busy || !rule || !!done}>Launch on testnet</button>
      {status && <p role="status" className="break-words">{status}</p>}
      {error && <p role="alert" className={`break-words ${red}`}>{error}</p>}
      {done && (
        <p>
          <Link className="underline" href={`/launch?id=${done.id}`}>Open launch #{String(done.id)}</Link>
        </p>
      )}
    </form>
  );
}
