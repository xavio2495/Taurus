// Reads a launch from chain: its rule (checked against the recorded hash), the bonds on it, and what around
// it could still be changed. Every read must agree on every RPC given.
// usage: node checker/chain.js <rpc[,rpc2]> <factory> <launch id> [bond contract] [message hub]
// Also importable in the browser.
import { check } from "./check.js";
import { render, bondLine } from "./card.js";
import { KINDS } from "./refute.js";
import { N_IN, N_OUT } from "../rules/schema.js";

const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const address = (w) => "0x" + w.slice(-40);
const ZERO = /^0x0{40}$/;
const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"; // EIP-1967
const BEACON_SLOT = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

// strict reads at one block: a node that disagrees, or fails, stops everything
export async function connect(rpc) {
  const urls = [rpc].flat().join(",").split(",").filter(Boolean);
  const ask = async (url, method, params) => {
    const res = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const { result, error } = await res.json();
    if (error || typeof result !== "string") throw new Error(`${method} failed on ${url}: ${error?.message ?? "no result"}`);
    return result;
  };
  const heads = await Promise.all(urls.map(async (u) => BigInt(await ask(u, "eth_blockNumber", []))));
  // the lowest head is a block every node should already have
  const block = "0x" + heads.reduce((a, b) => (b < a ? b : a)).toString(16);
  const agreed = async (method, params) => {
    const all = await Promise.all(urls.map((u) => ask(u, method, [...params, block])));
    if (all.some((r) => r !== all[0])) throw new Error(`RPCs disagree on ${method} ${JSON.stringify(params)} at block ${block}`);
    return all[0];
  };
  return {
    block, urls,
    call: async (to, data) => {
      const result = await agreed("eth_call", [{ to, data }]);
      if (result === "0x") throw new Error(`call to ${to} returned nothing`);
      return result.slice(2);
    },
    slot: (at, key) => agreed("eth_getStorageAt", [at, key]),
    // for optional getters: null when the contract has none. A transport error looks the same, so
    // upgradeability() treats null as "not shown to be frozen"
    maybe: (to, data) => agreed("eth_call", [{ to, data }]).then((r) => (r.length === 66 ? r.slice(2) : null), (e) => {
      if (/disagree/.test(e.message)) throw e;
      return null;
    }),
  };
}

// the money behind the card's sentences
export async function fetchBonds(rpc, bondContract, launchId) {
  const { call } = await connect(rpc);
  const [, , ...ids] = (await call(bondContract, "0x166823eb" + word(launchId))).match(/.{64}/g); // claimsOf: offset, length
  return Promise.all(ids.map(async (id) => {
    // getClaim: launcher, end, closed, kind, param, currency, amount, launchId
    const c = (await call(bondContract, "0x5aef2447" + id)).match(/.{64}/g).map((w) => BigInt("0x" + w));
    return {
      id: Number(BigInt("0x" + id)), kind: KINDS[Number(c[3])], param: Number(c[4]), amount: c[6],
      currency: "0x" + c[5].toString(16).padStart(40, "0"), end: Number(c[1]), closed: c[2] === 1n,
    };
  }));
}

export async function fetchRule(rpc, factory, id) {
  const { call } = await connect(rpc);
  // getLaunch(uint256): token, quote, launcher, auction, circuitId, netlistHash, poolId
  const launch = (await call(factory, "0x5930d3ce" + word(id))).match(/.{64}/g);
  const circuitId = BigInt("0x" + launch[4]);
  const processor = address(await call(factory, "0xce1b1d43")); // processor()
  // permission bits are part of a v4 hook's address: this one is asked before anyone adds liquidity
  const hook = BigInt("0x" + (await call(factory, "0x7f5a7c7b"))); // hook()
  if ((hook & 0x3fffn) !== 0x2844n) throw new Error("this factory's hook does not restrict who adds liquidity");
  // the same bytes wire up differently under another input count, so the declared shape has to be the schema's
  const [nIn, nOut, nState, gates] = (await call(processor, "0x084d60f1" + word(circuitId))).match(/.{64}/g).map((w) => Number(BigInt("0x" + w)));
  if (nIn !== N_IN || nOut !== N_OUT || nState > 8 || gates > 4096) {
    throw new Error(`circuit ${circuitId} is declared with ${nIn} inputs, ${nOut} outputs and ${nState} state bits and ${gates} records, not the rule schema's shape`);
  }
  const raw = await call(processor, "0x3fc4be56" + word(circuitId)); // netlist(uint256)
  const length = Number(BigInt("0x" + raw.slice(64, 128)));
  const bytes = Uint8Array.from(raw.slice(128, 128 + length * 2).match(/../g) ?? [], (h) => parseInt(h, 16));
  const sha = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
  if (sha !== launch[5]) throw new Error(`netlist does not match the launch record: ${sha} != ${launch[5]}`);
  return { token: address(launch[0]), processor, circuitId, sha, bytes };
}

// Can the code at `at` still be replaced, and does anyone own it? Sees the standard proxy slots only.
export async function upgradeability(chain, at) {
  const { slot, maybe } = chain;
  const ownerOf = async (a) => { const w = await maybe(a, "0x8da5cb5b"); return w && address(w); };
  const [implementation, beacon] = (await Promise.all([slot(at, IMPLEMENTATION_SLOT), slot(at, BEACON_SLOT)])).map(address);
  const owner = await ownerOf(at);
  if (!ZERO.test(beacon)) {
    const keeper = await ownerOf(beacon);
    const frozen = keeper !== null && ZERO.test(keeper);
    return { frozen, owner, text: frozen ? `beacon proxy, beacon ownership renounced: code cannot change` : `beacon proxy: its code can be replaced by ${keeper ?? "whoever controls the beacon"}` };
  }
  if (!ZERO.test(implementation)) {
    const sealed = BigInt("0x" + ((await maybe(at, "0x631f9852")) ?? "0")) === 1n; // isSealed()
    return { frozen: sealed, owner, implementation, text: sealed ? `proxy, sealed (implementation ${implementation})` : `UNSEALED proxy: implementation ${implementation} can be replaced by ${owner ?? "its admin"}` };
  }
  return { frozen: true, owner, text: "no upgrade proxy: code cannot change" };
}

export async function fetchStatus(rpc, factory, hub) {
  const chain = await connect(rpc);
  const get = async (selector) => address(await chain.call(factory, selector));
  const parts = [["launch factory", factory], ["rule hook", await get("0x7f5a7c7b")], ["circuit processor", await get("0xce1b1d43")], ["Uniswap PoolManager", await get("0xdc4c90d3")]];
  if (hub) parts.push(["message hub", hub]);
  return Promise.all(parts.map(async ([name, at]) => {
    const s = await upgradeability(chain, at);
    // v4 itself lets the PoolManager's owner add a protocol fee, which no rule circuit sees
    const fee = name === "Uniswap PoolManager" && s.owner && !ZERO.test(s.owner)
      ? `; its owner ${s.owner} can add a protocol fee of up to 0.1% on top of the card's fee` : "";
    return { name, address: at, warn: !s.frozen || fee !== "", text: s.text + fee };
  }));
}

if (globalThis.process?.argv[1]?.endsWith("chain.js")) {
  const [rpc, factory, id, bondContract, hub] = process.argv.slice(2);
  const rule = await fetchRule(rpc, factory, id);
  console.log(`token ${rule.token}\ncircuit ${rule.circuitId} on ${rule.processor}, sha256 ${rule.sha}\n${render(check(rule.bytes))}`);
  for (const b of bondContract ? await fetchBonds(rpc, bondContract, id) : []) console.log(`bond ${b.id}: ${bondLine(b)}`);
  for (const s of await fetchStatus(rpc, factory, hub)) console.log(`${s.warn ? "WARNING" : "FIXED  "} ${s.name} ${s.address}: ${s.text}`);
}
