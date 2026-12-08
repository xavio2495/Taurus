"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  bytesToHex, formatUnits, hexToBytes, keccak256, parseAbi, parseEther, parseUnits, toBytes,
  type Address, type Hex,
} from "viem";
import { check } from "../../../circuits/checker/check.js";
import { N_IN, N_OUT } from "../../../circuits/rules/schema.js";
import { fetchBonds } from "../../../circuits/checker/chain.js";
import { KINDS } from "../../../circuits/checker/refute.js";
import { RPC, client, processorAbi } from "../chain";
import { amount } from "../format";
import { forgetLaunches } from "../launches";
import { ADDRESSES, LAUNCH } from "../deployments";
import { contractsCanChange } from "../badge";
import { Stamp } from "../stamp";
import { Hint } from "../ui";
import { Lines } from "../rule-card";
import { connect, send } from "../launch/wallet";
import { card } from "../../../circuits/checker/card.js";
import { MAX_RECORDS, auctionParams, checkDetails, provedClaims, ruleBytes, simpleAuction, startTick, toWebp } from "./params";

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
const metadataAbi = parseAbi(["function set(uint256 launchId, string description, bytes image, string website, string x)"]);
const PRESETS = ADDRESSES.rulePresets;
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

const red = "text-warn";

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

export function NewLaunch() {
  const [rule, setRule] = useState<Checked>();
  const [ruleError, setRuleError] = useState("");
  const [existing, setExisting] = useState<bigint | null>();
  const [withAuction, setWithAuction] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: bigint }>();
  const [preset, setPreset] = useState<number | null>(PRESETS[0].circuitId); // null = an uploaded rule
  const [canChange, setCanChange] = useState<boolean | null>();
  // steps after the launch itself, so a failed one can be tried again without launching twice
  const [steps, setSteps] = useState<{ label: string; run: () => Promise<unknown>; done: boolean }[]>([]);
  const [terms, setTerms] = useState("");
  const [image, setImage] = useState<{ bytes: Uint8Array<ArrayBuffer>; url: string }>();

  // a slower, earlier choice must never replace a later one: the rule launched is the one on screen
  const latest = useRef(0);
  async function pick(bytes: () => Promise<Uint8Array<ArrayBuffer>>) {
    const turn = ++latest.current;
    const current = () => turn === latest.current;
    setRule(undefined);
    setExisting(undefined);
    setRuleError("");
    try {
      const checked = await inspect(await bytes());
      if (!current()) return;
      setRule(checked);
      const found = await findCircuit(checked).catch(() => undefined);
      if (current()) setExisting(found);
    } catch (e) {
      if (current()) setRuleError(`Refused: ${(e as Error).message.split("\n")[0]}`);
    }
  }

  // a preset's card is checked on the bytes the processor holds, like everything else
  function choose(circuitId: number) {
    setPreset(circuitId);
    pick(async () =>
      hexToBytes(
        await client.readContract({ address: processor, abi: processorAbi, functionName: "netlist", args: [BigInt(circuitId)] }),
      ) as Uint8Array<ArrayBuffer>,
    );
  }
  useEffect(() => {
    contractsCanChange().then(setCanChange);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => choose(PRESETS[0].circuitId));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with the first preset
  }, []);

  async function picture(file: File | undefined) {
    setError("");
    if (!file) return setImage(undefined);
    try {
      const bytes = await toWebp(file);
      setImage({ bytes, url: URL.createObjectURL(new Blob([bytes], { type: "image/webp" })) });
    } catch (e) {
      setImage(undefined);
      setError((e as Error).message);
    }
  }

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
      const [description, website, x] = [text("description"), text("website"), text("x")];
      // every input is checked before the first transaction
      checkDetails(description, website, x);
      const params = () =>
        auctionParams(
          simpleAuction(
            { percentForSale: text("percentForSale"), lowestPrice: text("lowestPrice"), biddingMinutes: text("biddingMinutes") },
            supply, decimals,
          ),
          supply, decimals, Math.floor(Date.now() / 1000),
        );
      if (withAuction) params();
      const cap = Number(text("startCap"));
      const tick = withAuction ? 0 : startTick(Number(formatUnits(supply, 18)) / cap);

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
      forgetLaunches();
      setDone({ id });

      const after: typeof steps = [];
      if (description || website || x || image) {
        after.push({
          label: "Save the picture and description", done: false,
          run: async () =>
            send(await connect(), {
              address: LAUNCH.TokenMetadata as Address, abi: metadataAbi, functionName: "set",
              args: [id, description, bytesToHex(image?.bytes ?? new Uint8Array()), website, x],
            }),
        });
      }
      for (const b of bonds) {
        after.push({
          label: `Bond ${formatUnits(b.amount, 18)} OKB on “${b.text}”`, done: false,
          run: async () => {
            // a retry after a lost receipt must not post the same claim a second time
            const posted = await fetchBonds(RPC, bondContract, Number(id));
            if (posted.some((p) => p.kind === KINDS[b.kind] && p.param === b.param)) return;
            await send(await connect(), {
              address: bondContract, abi: postAbi, functionName: "post", args: [id, b.kind, b.param, NATIVE, b.amount], value: b.amount,
            });
          },
        });
      }
      setSteps(after);
      let failed = 0;
      for (const [i, step] of after.entries()) {
        setStatus(`${step.label}: confirm in your wallet…`);
        try {
          await step.run();
          setSteps((all) => all.map((s, j) => (j === i ? { ...s, done: true } : s)));
        } catch {
          failed++;
        }
      }
      setStatus(
        `Launched #${id} with rule circuit #${circuit}${bonds.length ? ` and ${bonds.length} bond${bonds.length > 1 ? "s" : ""}` : ""}.` +
          (failed ? ` ${failed} step${failed > 1 ? "s" : ""} after the launch did not go through: retry below.` : ""),
      );
    } catch (e) {
      const message = (e as Error).message;
      const refusal = Object.keys(REFUSALS).find((name) => message.includes(`${name}()`));
      setStatus("");
      setError(refusal ? REFUSALS[refusal] : message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  async function again(i: number) {
    setBusy(true);
    setError("");
    try {
      await steps[i].run();
      setSteps((all) => all.map((s, j) => (j === i ? { ...s, done: true } : s)));
    } catch (e) {
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  // the auction's full settings, worked out from the three choices, for reading before signing
  function describe(form: HTMLFormElement) {
    const f = new FormData(form);
    const text = (name: string) => String(f.get(name) ?? "").trim();
    try {
      const quote = text("quote") || NATIVE;
      const symbol = quote === NATIVE ? "OKB" : "Test USDT0";
      const a = simpleAuction(
        { percentForSale: text("percentForSale"), lowestPrice: text("lowestPrice"), biddingMinutes: text("biddingMinutes") },
        parseUnits(text("supply"), 18), quote === NATIVE ? 18 : 6,
      );
      const perToken = (perLot: string) => `${amount(Number(perLot) / Number(a.lotSize))} ${symbol} per token`;
      setTerms(
        `${a.lots} lots of ${a.lotSize} tokens. Reserve ${perToken(a.reserve)}, price step ${perToken(a.priceStep)}, minimum deposit ${a.minDeposit} ${symbol}. ` +
          `An unrevealed bid loses ${a.forfeitPercent}%. Bidding ${a.biddingMinutes} minutes, proof within ${a.proofMinutes} minutes, ` +
          `then ${a.revealHours} hours to reveal and ${a.settleHours} hours to settle.`,
      );
    } catch {
      setTerms("");
    }
  }

  const warnings = rule ? card(rule.r).filter((l) => !l.ok).length : undefined;

  return (
    <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}
      onInput={(e) => describe(e.currentTarget)} onFocus={(e) => describe(e.currentTarget)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">Name<Input name="name" required maxLength={40} /></label>
        <label className="block">Ticker<Input name="symbol" required maxLength={11} /></label>
      </div>
      <div className="flex items-center gap-4">
        {image && (
          // eslint-disable-next-line @next/next/no-img-element -- a blob URL
          <img src={image.url} alt="" className="size-16 border object-cover" />
        )}
        <label className="block grow">
          Picture (optional, cropped square)
          <Input type="file" accept="image/*" onChange={(e) => picture(e.target.files?.[0])} />
        </label>
      </div>
      <label className="block">Description (optional)<Textarea name="description" maxLength={280} /></label>

      <fieldset className="space-y-2">
        <legend className="font-semibold">Trading rule</legend>
        <NativeSelect
          className="w-full" aria-label="Trading rule" value={preset ?? ""}
          onChange={(e) => e.target.value && choose(Number(e.target.value))}
        >
          {PRESETS.map((p) => <option key={p.key} value={p.circuitId}>{p.name}</option>)}
          {preset === null && <option value="">Your uploaded rule</option>}
        </NativeSelect>
        <p className="text-sm text-muted-foreground">{PRESETS.find((p) => p.circuitId === preset)?.description}</p>
        <div aria-live="polite" className="border p-3">
          <p className="mb-2 text-xs text-muted-foreground">Preview, not yet checked against a launch on chain.</p>
          {ruleError ? (
            <p role="alert" className={`break-words ${red}`}>{ruleError}</p>
          ) : !rule ? (
            <p>Checking every input in your browser…</p>
          ) : (
            <details open={!!warnings}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <Stamp warnings={warnings} canChange={canChange} /> <span className="text-sm underline">See the card buyers will see</span>
              </summary>
              <Lines r={rule.r} sha={rule.sha} />
            </details>
          )}
          {rule && preset === null && (
            <p className="mt-2 text-sm">
              {existing === undefined ? "Looking for it on the processor…"
                : existing === null ? "Not on the processor yet: creating will tape it out first."
                : `Already taped out as circuit #${existing}; it will be reused.`}
            </p>
          )}
        </div>
      </fieldset>

      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-primary" checked={withAuction} onChange={(e) => { setWithAuction(e.target.checked); const form = e.target.form!; setTimeout(() => describe(form)); }} />
        Start with a sealed auction: everyone pays one price
      </label>
      {withAuction ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">Share of supply for sale, %<Input name="percentForSale" inputMode="decimal" defaultValue="30" required /></label>
          <label className="block">Lowest price per token<Input name="lowestPrice" inputMode="decimal" defaultValue="0.000001" required /></label>
          <label className="block">
            Bidding lasts
            <NativeSelect name="biddingMinutes" className="w-full" defaultValue="60">
              <option value="10">10 minutes</option>
              <option value="60">1 hour</option>
              <option value="360">6 hours</option>
              <option value="1440">1 day</option>
            </NativeSelect>
          </label>
          {terms && <p className="text-sm text-muted-foreground sm:col-span-3">You will sign: {terms}</p>}
        </div>
      ) : (
        <label className="block">
          Starting market cap, OKB
          <Input name="startCap" inputMode="decimal" defaultValue="1000" required />
        </label>
      )}

      <details className="border p-3">
        <summary className="cursor-pointer font-semibold">Advanced</summary>
        <div className="mt-3 space-y-4">
          <label className="block">Total supply<Input name="supply" inputMode="decimal" defaultValue="1000000000" required /></label>
          <label className="block">Website<Input name="website" placeholder="https://" /></label>
          <label className="block">X link<Input name="x" placeholder="https://x.com/" /></label>
          <label className="block">
            Auction currency
            <NativeSelect name="quote" className="w-full" disabled={!withAuction}>
              <option value={NATIVE}>OKB</option>
              <option value={ADDRESSES.TestUSDT0}>Test USDT0</option>
            </NativeSelect>
          </label>
                    <label className="block">
            Your own rule: netlist bytes (.hex or .bin)
            <Input
              type="file" accept=".hex,.bin"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setPreset(null);
                pick(async () => ruleBytes(new Uint8Array(await file.arrayBuffer())) as Uint8Array<ArrayBuffer>);
              }}
            />
          </label>
          <Hint label="Limits for your own rule">
            Rules are limited to {MAX_RECORDS.toLocaleString("en-US")} gates, so a rule always fits in one tape-out transaction.
            Pool-only launches are priced in OKB.
          </Hint>
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-semibold">
              Bonds
              <Hint label="What a bond is">
                Put OKB behind a line the checker proved. Anyone who breaks it takes half and half is burned; otherwise you get it
                back after the window.
              </Hint>
            </div>
            {rule && provedClaims(rule.r).map((c, i) => (
              <label key={`${rule.sha}${c.kind}`} className="block">
                “{c.text}” — OKB to bond
                <Input name={`bond${i}`} inputMode="decimal" placeholder="0" />
              </label>
            ))}
          </div>
        </div>
      </details>

      <Button type="submit" size="lg" className="w-full" disabled={busy || !rule || !!done}>Create token on testnet</Button>
      {status && <p role="status" className="break-words">{status}</p>}
      {error && <p role="alert" className={`break-words ${red}`}>{error}</p>}
      {done && !busy && steps.map((s, i) => !s.done && (
        <Button key={s.label} type="button" size="lg" variant="outline" onClick={() => again(i)}>Retry: {s.label}</Button>
      ))}
      {done && (
        <p>
          <Link className="underline" href={`/trade?id=${done.id}`}>Open launch #{String(done.id)}</Link>
        </p>
      )}
    </form>
  );
}
