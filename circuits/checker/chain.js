// Reads a launch's rule from chain and checks that its bytes are the ones the factory recorded.
// usage: node checker/chain.js <rpc> <factory> <launch id> [bond contract]     (also importable in the browser)
import { check } from "./check.js";
import { render } from "./card.js";
import { KINDS } from "./refute.js";

const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const caller = (rpc) => async (to, data) => {
    const res = await fetch(rpc, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
    });
    const { result, error } = await res.json();
    if (error || !result || result === "0x") throw new Error(`call to ${to} failed: ${error?.message ?? "empty result"}`);
    return result.slice(2);
};

// the money behind the card's sentences. status: "open", "refuted or released" once closed, "window over" after
export async function fetchBonds(rpc, bondContract, launchId) {
  const call = caller(rpc);
  const [, , ...ids] = (await call(bondContract, "0x166823eb" + word(launchId))).match(/.{64}/g); // offset, length
  return Promise.all(ids.map(async (id) => {
    // launcher, end, closed, kind, param, currency, amount, launchId
    const c = (await call(bondContract, "0x5aef2447" + id)).match(/.{64}/g).map((w) => BigInt("0x" + w));
    return {
      id: Number(BigInt("0x" + id)), kind: KINDS[Number(c[3])], param: Number(c[4]), amount: c[6],
      currency: "0x" + c[5].toString(16).padStart(40, "0"), end: Number(c[1]), closed: c[2] === 1n,
    };
  }));
}

export async function fetchRule(rpc, factory, id) {
  const call = caller(rpc);
  // getLaunch(uint256): token, quote, launcher, auction, circuitId, netlistHash, poolId
  const launch = (await call(factory, "0x5930d3ce" + word(id))).match(/.{64}/g);
  const circuitId = BigInt("0x" + launch[4]);
  const processor = "0x" + (await call(factory, "0xce1b1d43")).slice(24); // processor()
  const raw = await call(processor, "0x3fc4be56" + word(circuitId)); // netlist(uint256)
  const length = Number(BigInt("0x" + raw.slice(64, 128)));
  const bytes = Uint8Array.from(raw.slice(128, 128 + length * 2).match(/../g) ?? [], (h) => parseInt(h, 16));
  const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  if (sha !== launch[5]) throw new Error(`netlist does not match the launch record: ${sha} != ${launch[5]}`);
  return { token: "0x" + launch[0].slice(24), processor, circuitId, sha, bytes };
}

if (globalThis.process?.argv[1]?.endsWith("chain.js")) {
  const [rpc, factory, id, bondContract] = process.argv.slice(2);
  const rule = await fetchRule(rpc, factory, id);
  console.log(`token ${rule.token}\ncircuit ${rule.circuitId} on ${rule.processor}, sha256 ${rule.sha}\n${render(check(rule.bytes))}`);
  for (const b of bondContract ? await fetchBonds(rpc, bondContract, id) : []) {
    const state = b.closed ? "closed" : b.end * 1000 > Date.now() ? `refutable until ${new Date(b.end * 1000).toISOString()}` : "window over";
    console.log(`bond ${b.id}: ${b.amount} wei of ${b.currency} on ${b.kind}${b.param ? ` ${b.param}` : ""}, ${state}`);
  }
}
