// Market figures for a launch's token page. Browser-safe. This is display data from one node, not part of the
// proved card. Public X Layer nodes cap a log query at 100 blocks and a batch at 10 calls, but answer reads of
// old blocks, so price and volume come from two reads of state and only the holder count scans logs.

const BATCH = 10, SPAN = 100n, DAY = 86400n;
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const word = (n) => BigInt(n).toString(16).padStart(64, "0");
const words = (data) => (data.slice(2).match(/.{64}/g) ?? []).map((w) => BigInt("0x" + w));
const address = (n) => "0x" + n.toString(16).padStart(40, "0");
const hex = (n) => "0x" + n.toString(16);

// calls: [method, params][] → results in order. With `pruned`, a block the node no longer serves answers null.
async function batch(rpc, calls, pruned = false) {
  const out = [];
  for (let i = 0; i < calls.length; i += BATCH) {
    const body = calls.slice(i, i + BATCH).map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
    const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const replies = await res.json();
    if (!Array.isArray(replies)) throw new Error(replies?.error?.message ?? "bad reply from the node");
    replies.sort((a, b) => a.id - b.id);
    for (const r of replies) {
      if (r.error && !(pruned && /block not found/i.test(r.error.message))) throw new Error(r.error.message);
      out.push(r.error ? null : r.result);
    }
    if (replies.length !== body.length) throw new Error("the node dropped part of a batch");
  }
  return out;
}
const one = async (rpc, method, params) => (await batch(rpc, [[method, params]]))[0];
const call = (to, data, block = "latest") => ["eth_call", [{ to, data }, block]];

// the first block in [0, head] whose answer to `ask` passes `test`, given that it keeps passing afterwards.
// Ten probes travel in one batch, so a 50 million block chain takes 8 round trips. The node keeps no old state; a
// block it cannot serve is far older than anything searched for here, so it counts as not passing.
async function firstBlock(rpc, head, ask, test) {
  let lo = 0n, hi = head;
  while (lo < hi) {
    const probes = [...new Set(Array.from({ length: BATCH }, (_, i) => lo + ((hi - lo) * BigInt(i + 1)) / BigInt(BATCH + 1)))];
    const answers = await batch(rpc, probes.map((n) => ask(hex(n))), true);
    const first = answers.findIndex((a) => a !== null && test(a));
    if (first === -1) lo = probes.at(-1) + 1n;
    else {
      hi = probes[first];
      if (first > 0) lo = probes[first - 1] + 1n;
    }
  }
  return lo;
}

async function launchOf(rpc, factory, id) {
  const [launch, hook] = await batch(rpc, [call(factory, "0x5930d3ce" + word(id)), call(factory, "0x7f5a7c7b")]); // getLaunch, hook
  const [token, quote, , auction, , , poolId] = words(launch);
  return { token: address(token), quote: address(quote), auction: address(auction), poolId: word(poolId), open: poolId !== 0n, hook: address(words(hook)[0]) };
}

export async function fetchMarket(rpc, { factory, stateView }, launchId) {
  const l = await launchOf(rpc, factory, launchId);
  if (!l.open) return { open: false, token: l.token };
  const native = BigInt(l.quote) === 0n;
  const head = await one(rpc, "eth_getBlockByNumber", ["latest", false]);
  const now = BigInt(head.timestamp), block = BigInt(head.number);
  const reads = (at) => [call(stateView, "0xc815641c" + l.poolId, at), call(l.hook, "0xb5217bb4" + l.poolId, at)]; // getSlot0, pools
  const [slot, pool, supply, decimals] = await batch(rpc, [...reads(hex(block)), call(l.token, "0x18160ddd"),
    ...(native ? [] : [call(l.quote, "0x313ce567")])]);
  const [, , volume, , openedAt, , tokenIs0] = words(pool); // circuitId, supply, volume, launcher, openedAt, state, tokenIs0

  const sinceOpen = openedAt > now - DAY;
  // Blocks are found by what they hold or by timestamp, so no block time is assumed. For a young pool it has to
  // be by content: several blocks can share the opening second, some from before the pool existed.
  const then = sinceOpen
    ? await firstBlock(rpc, block, (n) => call(stateView, "0xc815641c" + l.poolId, n), (r) => BigInt("0x0" + r.slice(2, 66)) !== 0n)
    : await firstBlock(rpc, block, (n) => ["eth_getBlockByNumber", [n, false]], (b) => BigInt(b.timestamp) >= now - DAY);
  const [oldSlot, oldPool] = await batch(rpc, reads(hex(then)));

  const unit = 10 ** (18 - (native ? 18 : Number(words(decimals)[0])));
  const priceOf = (s) => {
    const ratio = (Number(words(s)[0]) / 2 ** 96) ** 2; // raw currency1 per raw currency0
    return (tokenIs0 ? ratio : 1 / ratio) * unit;
  };
  const price = priceOf(slot);
  // a pool younger than a day has traded all its volume inside the window
  const volume24hTokens = Number(volume - (sinceOpen ? 0n : words(oldPool)[2])) / 1e18;
  return {
    open: true, token: l.token, quote: l.quote, price, marketCap: price * (Number(words(supply)[0]) / 1e18),
    change24h: words(oldSlot)[0] === 0n ? null : price / priceOf(oldSlot) - 1, volume24hTokens, volume24h: volume24hTokens * price,
    sinceOpen, openedAt: Number(openedAt), block: Number(block),
  };
}

// Counts addresses holding the token, resuming where the last call stopped. `store` is a localStorage-like cache.
// shortcut: no reorg handling, add a confirmation depth if this is ever used for more than display
export async function fetchHolders(rpc, { factory, poolManager }, launchId, { store, maxChunks = 200 } = {}) {
  const l = await launchOf(rpc, factory, launchId);
  const head = BigInt(await one(rpc, "eth_blockNumber", []));
  const key = `taurus:holders:${factory}:${l.token}`.toLowerCase();
  let saved = JSON.parse(store?.getItem(key) ?? "null");
  if (!saved) {
    const born = await firstBlock(rpc, head, (n) => ["eth_getCode", [l.token, n]], (code) => code !== "0x");
    saved = { from: Number(born), next: Number(born), balances: {} };
  }
  const ranges = [];
  for (let from = BigInt(saved.next); from <= head && ranges.length < maxChunks; from += SPAN) {
    ranges.push([from, from + SPAN - 1n < head ? from + SPAN - 1n : head]);
  }
  const logs = await batch(rpc, ranges.map(([from, to]) => ["eth_getLogs", [{ address: l.token, topics: [TRANSFER], fromBlock: hex(from), toBlock: hex(to) }]]));
  const balances = new Map(Object.entries(saved.balances).map(([a, v]) => [a, BigInt(v)]));
  for (const log of logs.flat()) {
    const [from, to] = [log.topics[1], log.topics[2]].map((t) => "0x" + t.slice(-40));
    const value = BigInt(log.data);
    balances.set(from, (balances.get(from) ?? 0n) - value);
    balances.set(to, (balances.get(to) ?? 0n) + value);
  }
  if (ranges.length) saved.next = Number(ranges.at(-1)[1]) + 1;
  saved.balances = Object.fromEntries([...balances].filter(([, v]) => v !== 0n).map(([a, v]) => [a, String(v)]));
  store?.setItem(key, JSON.stringify(saved));
  const contracts = new Set([factory, poolManager, l.auction, "0x" + "0".repeat(40)].map((a) => a.toLowerCase()));
  const holders = [...balances].filter(([a, v]) => v > 0n && !contracts.has(a)).length;
  return { holders, complete: BigInt(saved.next) > head, scannedTo: saved.next - 1, from: saved.from };
}
