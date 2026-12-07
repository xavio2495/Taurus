// What a launcher types, turned into contract arguments, with the factory's limits checked in plain words first.
import { parseUnits } from "viem";

/** A rule file: hex text (with or without 0x) or the raw netlist bytes. */
export function ruleBytes(file: Uint8Array): Uint8Array {
  const text = new TextDecoder().decode(file).replace(/\s+/g, "").replace(/^0x/i, "");
  // a netlist starts with opcode 0 or 1, never with an ASCII hex digit
  if (file[0] > 1) {
    if (!text || text.length % 2 || /[^0-9a-f]/i.test(text)) throw new Error("The file is neither netlist bytes nor hex.");
    return Uint8Array.from(text.match(/../g)!, (h) => parseInt(h, 16));
  }
  return file;
}

/** The factory refuses circuits with more records than this. */
export const MAX_RECORDS = 4096;

/** Pool tick for "this many tokens per 1 OKB", on the pool's tick spacing of 60. */
export function startTick(tokensPerOkb: number): number {
  if (!(tokensPerOkb > 0) || !Number.isFinite(tokensPerOkb)) throw new Error("The starting price must be above zero.");
  const tick = Math.round(Math.log(tokensPerOkb) / Math.log(1.0001) / 60) * 60;
  if (Math.abs(tick) > 887220) throw new Error("The starting price is outside what the pool can hold.");
  return tick;
}

export type AuctionForm = {
  lots: string; lotSize: string; priceStep: string; reserve: string; minDeposit: string; forfeitPercent: string;
  biddingMinutes: string; proofMinutes: string; revealHours: string; settleHours: string;
};

export function auctionParams(f: AuctionForm, supply: bigint, quoteDecimals: number, now: number) {
  const whole = (value: string, what: string, min: number, max: number) => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${what} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  const lots = whole(f.lots, "Lots for sale", 1, 4095);
  const lot = parseUnits(f.lotSize, 18);
  const tick = parseUnits(f.priceStep, quoteDecimals);
  if (lot <= BigInt(0) || tick <= BigInt(0)) throw new Error("Tokens per lot and the price step must be above zero.");
  if (BigInt(lots) * lot >= supply) throw new Error("The auction must sell less than the whole supply: the rest seeds the pool.");

  const steps = (value: string, what: string, max: number) => {
    const units = parseUnits(value, quoteDecimals);
    if (units % tick !== BigInt(0)) throw new Error(`${what} must be a multiple of the price step.`);
    const n = units / tick;
    if (n < BigInt(1) || n > BigInt(max)) throw new Error(`${what} must be from 1 to ${max} price steps.`);
    return n;
  };
  const forfeit = Number(f.forfeitPercent);
  if (!(forfeit >= 5 && forfeit <= 10)) throw new Error("The forfeit must be from 5% to 10%.");

  const bidding = whole(f.biddingMinutes, "Bidding minutes", 5, 43_200);
  const proof = whole(f.proofMinutes, "Proof minutes", 10, 1440);
  const reveal = whole(f.revealHours, "Reveal hours", 24, 720);
  const settle = whole(f.settleHours, "Settle hours", 24, 720);
  const commitEnd = now + bidding * 60;
  const proveEnd = commitEnd + proof * 60;
  const revealEnd = proveEnd + reveal * 3600;

  return {
    lot, tick, supplyLots: BigInt(lots),
    reservePrice: steps(f.reserve, "The reserve price", 4095),
    minDepositTicks: steps(f.minDeposit, "The minimum deposit", 2 ** 20 - 1),
    forfeitBps: BigInt(Math.round(forfeit * 100)),
    commitEnd: BigInt(commitEnd), proveEnd: BigInt(proveEnd), revealEnd: BigInt(revealEnd),
    voidAt: BigInt(revealEnd + settle * 3600),
  };
}

/** Claims the card proved, as the bond contract's (kind, param). */
export function provedClaims(r: {
  sellBlocked: unknown; feeRises: unknown; freeBuyBucket: number; maxBuy: { bps: number } | null; maxSell: { bps: number } | null;
}) {
  const fee = Math.max(r.maxBuy?.bps ?? 0, r.maxSell?.bps ?? 0);
  const claims: { kind: number; param: number; text: string }[] = [];
  if (!r.sellBlocked) claims.push({ kind: 0, param: 0, text: "You can always sell." });
  if (fee <= 1000) claims.push({ kind: 1, param: fee, text: `No allowed swap pays a fee above ${fee / 100}%.` });
  if (!r.feeRises) claims.push({ kind: 2, param: 0, text: "The fee never rises after your swap." });
  if (r.freeBuyBucket >= 0) {
    const share = +(100 * 2 ** (r.freeBuyBucket - 40)).toPrecision(3);
    const text = r.freeBuyBucket >= 63 ? "Buys are never blocked." : `A buy under ${share}% of supply in a single swap is never blocked.`;
    claims.push({ kind: 3, param: r.freeBuyBucket, text });
  }
  return claims;
}
