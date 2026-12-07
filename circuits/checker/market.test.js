// Against a fork of X Layer testnet with the deployed contracts: MARKET_FORK=1 npm test (needs Foundry).
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fetchMarket, fetchHolders } from "./market.js";

const record = (f) => JSON.parse(readFileSync(new URL(`../../contracts/deployments/${f}.json`, import.meta.url)));
const RPC = "http://127.0.0.1:8549";
// anvil's unlocked development account, so no key is handled
const ME = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
const cast = (...args) => String(execFileSync("cast", [...args, "--rpc-url", RPC])).trim();
const send = (...args) => cast("send", "--unlocked", "--from", ME, ...args);

test("price, change, volume and holders follow real trades on a fork", { skip: !process.env.MARKET_FORK, timeout: 600_000 }, async () => {
  const infra = record("1952"), launch = record("1952-launch");
  const anvil = spawn("anvil", ["--fork-url", "https://testrpc.xlayer.tech", "--port", "8549", "--silent"], { stdio: "ignore" });
  try {
    for (let i = 0; ; i++) {
      try { cast("chain-id"); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 1000)); }
    }
    const deps = { factory: launch.LaunchFactory, stateView: infra.StateView, poolManager: infra.PoolManager };
    const id = cast("call", deps.factory, "count()(uint256)");
    // several blocks in the second the pool opens: its timestamp alone does not say which block opened it
    cast("rpc", "anvil_setBlockTimestampInterval", "0");
    cast("rpc", "anvil_mine", "3");
    send(deps.factory, "launch(string,string,uint256,uint256,address,int24)", "M", "M", "1000000000000000000000000000",
      String(infra.rulePresets[2].circuitId), "0x" + "0".repeat(40), "138180");
    const fresh = await fetchMarket(RPC, deps, id);
    assert.equal(fresh.open, true);
    assert.equal(fresh.sinceOpen, true);
    cast("rpc", "anvil_removeBlockTimestampInterval");
    assert.ok(Math.abs(fresh.change24h) < 1e-9 && fresh.volume24hTokens === 0);
    assert.ok(Math.abs(fresh.price / 1.0001 ** -138180 - 1) < 1e-6, String(fresh.price));
    assert.ok(Math.abs(fresh.marketCap / (fresh.price * 1e9) - 1) < 1e-9);

    const pool = `(0x${"0".repeat(40)},${fresh.token},0,60,${launch.RuleHook})`;
    const buy = (value) => send(infra.PoolSwapTest, "swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)",
      pool, `(true,-${value},4295128740)`, "(false,false)", "0x", "--value", value);
    const balance = () => Number(cast("call", fresh.token, "balanceOf(address)(uint256)", ME).split(" ")[0]) / 1e18;
    buy("1000000000000000000");
    const first = balance();
    const young = await fetchMarket(RPC, deps, id);
    assert.ok(young.change24h > 0, "a buy raises the price");
    assert.ok(Math.abs(young.volume24hTokens / first - 1) < 1e-9, `${young.volume24hTokens} vs ${first}`);

    // a day later only the new trade counts, and change is measured from a day ago
    cast("rpc", "evm_increaseTime", "90000");
    cast("rpc", "anvil_mine", "2");
    buy("1000000000000000000");
    const later = await fetchMarket(RPC, deps, id);
    assert.equal(later.sinceOpen, false);
    assert.ok(Math.abs(later.volume24hTokens / (balance() - first) - 1) < 1e-9);
    assert.ok(Math.abs(later.change24h - (later.price / young.price - 1)) < 1e-9);

    const cache = new Map(), store = { getItem: (k) => cache.get(k) ?? null, setItem: (k, v) => cache.set(k, v) };
    send(fresh.token, "transfer(address,uint256)", "0x000000000000000000000000000000000000beef", "1");
    assert.deepEqual((({ holders, complete }) => ({ holders, complete }))(await fetchHolders(RPC, deps, id, { store })), { holders: 2, complete: true });
    // resumes from the cache: sending everything on leaves one holder fewer than a new address adds
    send(fresh.token, "transfer(address,uint256)", "0x000000000000000000000000000000000000beef", cast("call", fresh.token, "balanceOf(address)(uint256)", ME).split(" ")[0]);
    assert.equal((await fetchHolders(RPC, deps, id, { store })).holders, 1);
  } finally {
    anvil.kill();
  }
});
