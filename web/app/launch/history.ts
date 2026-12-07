// A token's trades and balances from logs. Public X Layer nodes cap a log query at 100 blocks and a batch at
// 10 calls, so the scan moves forward in batches, reports after each, and resumes from a cache.
// Display data from one node, not part of the proved card.
// shortcut: no reorg handling, add a confirmation depth if this is ever used for more than display

const SPAN = 100;
const BATCH = 10;
export const SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
export const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export type Log = { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string };
export type Trade = { block: number; tx: string; buy: boolean; tokens: number; quote: number; price: number; trader: string };
export type History = { from: number; next: number; trades: Trade[]; balances: Record<string, string> };
export type Pool = { token: string; poolId: string; poolManager: string; tokenIs0: boolean; quoteDecimals: number };

const signed = (word: string) => BigInt.asIntN(256, BigInt("0x" + word));
const addressOf = (topic: string) => "0x" + topic.slice(-40).toLowerCase();

/** Folds one range's logs (in chain order) into the history. */
export function apply(history: History, logs: Log[], pool: Pool): History {
  const balances = new Map(Object.entries(history.balances).map(([a, v]) => [a, BigInt(v)]));
  const trades = [...history.trades];
  const manager = pool.poolManager.toLowerCase();
  const moves = new Map<string, { from: string; to: string }[]>(); // token transfers by transaction

  for (const log of logs) {
    if (log.topics[0] !== TRANSFER || log.address.toLowerCase() !== pool.token.toLowerCase()) continue;
    const [from, to] = [addressOf(log.topics[1]), addressOf(log.topics[2])];
    const value = BigInt(log.data);
    balances.set(from, (balances.get(from) ?? BigInt(0)) - value);
    balances.set(to, (balances.get(to) ?? BigInt(0)) + value);
    moves.set(log.transactionHash, [...(moves.get(log.transactionHash) ?? []), { from, to }]);
  }
  for (const log of logs) {
    if (log.topics[0] !== SWAP || log.address.toLowerCase() !== manager || log.topics[1] !== pool.poolId) continue;
    const words = log.data.slice(2).match(/.{64}/g)!;
    // amounts are the trader's: positive is received
    const [amount0, amount1] = [signed(words[0]), signed(words[1])];
    const [token, quote] = pool.tokenIs0 ? [amount0, amount1] : [amount1, amount0];
    const buy = token > BigInt(0);
    const ratio = (Number(BigInt("0x" + words[2])) / 2 ** 96) ** 2; // raw currency1 per raw currency0
    const unit = 10 ** (18 - pool.quoteDecimals);
    // the router is the swap's sender, so the trader is the other end of the token transfer
    const move = moves.get(log.transactionHash)?.find((m) => (buy ? m.from : m.to) === manager);
    trades.push({
      block: Number(log.blockNumber),
      tx: log.transactionHash,
      buy,
      tokens: Math.abs(Number(token)) / 1e18,
      quote: Math.abs(Number(quote)) / 10 ** pool.quoteDecimals,
      price: (pool.tokenIs0 ? ratio : 1 / ratio) * unit,
      trader: move ? (buy ? move.to : move.from) : "",
    });
  }
  return {
    ...history,
    trades: trades.slice(-500),
    balances: Object.fromEntries([...balances].filter(([, v]) => v !== BigInt(0)).map(([a, v]) => [a, String(v)])),
  };
}

// with `pruned`, a block the node no longer serves answers null
async function rpc(url: string, calls: [string, unknown[]][], pruned = false): Promise<unknown[]> {
  const body = calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }));
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const replies = (await response.json()) as { id: number; result?: unknown; error?: { message: string } }[];
  if (!Array.isArray(replies) || replies.length !== body.length) throw new Error("the node refused a batch");
  return replies.sort((a, b) => a.id - b.id).map((r) => {
    if (r.error && !(pruned && /block not found/i.test(r.error.message))) throw new Error(r.error.message);
    return r.error ? null : r.result;
  });
}

const hex = (n: number) => "0x" + n.toString(16);

/** Calls `report` as the scan advances; stops when `alive` says so. */
export async function scan(url: string, pool: Pool, report: (h: History, done: boolean) => void, alive: () => boolean) {
  const head = Number((await rpc(url, [["eth_blockNumber", []]]))[0]);
  const key = `taurus:history:${pool.poolManager}:${pool.poolId}`;
  let history = JSON.parse(localStorage.getItem(key) ?? "null") as History | null;
  if (!history) {
    // the block the token was created in, ten probes to a request
    let lo = 0;
    let hi = head;
    while (lo < hi) {
      const probes = [...new Set(Array.from({ length: BATCH }, (_, i) => lo + Math.floor(((hi - lo) * (i + 1)) / (BATCH + 1))))];
      const codes = await rpc(url, probes.map((n): [string, unknown[]] => ["eth_getCode", [pool.token, hex(n)]]), true);
      // a block too old to be served is from before the token
      const first = codes.findIndex((code) => code !== null && code !== "0x");
      if (first === -1) lo = probes[probes.length - 1] + 1;
      else {
        hi = probes[first];
        if (first > 0) lo = probes[first - 1] + 1;
      }
    }
    history = { from: lo, next: lo, trades: [], balances: {} };
  }
  report(history, history.next > head);
  while (history.next <= head && alive()) {
    const ranges: [number, number][] = [];
    for (let from = history.next; from <= head && ranges.length < BATCH; from += SPAN) ranges.push([from, Math.min(from + SPAN - 1, head)]);
    const results = (await rpc(url, ranges.map(([from, to]) => [
      "eth_getLogs",
      [{ address: [pool.token, pool.poolManager], topics: [[SWAP, TRANSFER]], fromBlock: hex(from), toBlock: hex(to) }],
    ]))) as Log[][];
    history = { ...apply(history, results.flat(), pool), next: ranges[ranges.length - 1][1] + 1 };
    localStorage.setItem(key, JSON.stringify(history));
    report(history, history.next > head);
  }
}
