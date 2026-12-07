// Three judges of the same rules on a fork of X Layer testnet: the browser checker, the ForAll contract and the
// processor's own step. FORALL_FORK=1 npm test (needs Foundry and `forge build` in contracts/).
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { verifyCircuit, verifyOnChain } from "./onchain.js";
import { check } from "./check.js";
import { counterexample, KINDS } from "./refute.js";
import { FEE_BPS, N_IN } from "../rules/schema.js";

const record = (f) => JSON.parse(readFileSync(new URL(`../../contracts/deployments/${f}.json`, import.meta.url)));
const RPC = "http://127.0.0.1:8557";
const ME = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"; // anvil's unlocked development account
const cast = (...args) => String(execFileSync("cast", [...args, "--rpc-url", RPC])).trim();

test("checker, on-chain verifier and step agree on every preset and the trap", { skip: !process.env.FORALL_FORK, timeout: 600_000 }, async () => {
  const infra = record("1952"), launch = record("1952-launch");
  const anvil = spawn("anvil", ["--fork-url", "https://testrpc.xlayer.tech", "--port", "8557", "--silent"], { stdio: "ignore" });
  try {
    for (let i = 0; ; i++) {
      try { cast("chain-id"); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 1000)); }
    }
    const forAll = /Deployed to: (0x[0-9a-fA-F]{40})/.exec(String(execFileSync("forge",
      ["create", "src/ForAll.sol:ForAll", "--rpc-url", RPC, "--unlocked", "--from", ME, "--broadcast", "--constructor-args", infra.Processor],
      { cwd: new URL("../../contracts/", import.meta.url) })))[1];

    const step = (id, state, x) => {
      const bytes = (v, n) => "0x" + Array.from({ length: n }, (_, i) => ((v >> (8 * i)) & 255).toString(16).padStart(2, "0")).join("");
      const [next, out] = cast("call", infra.Processor, "step(uint256,bytes,bytes)(bytes,bytes)", String(id), bytes(state, 1), bytes(x, 3)).split("\n");
      const o = parseInt(out.slice(2) || "0", 16);
      return { next: parseInt(next.slice(2) || "0", 16), allow: o & 1, bps: FEE_BPS[(o >> 1) & 7] };
    };
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) % (1 << N_IN);

    for (const id of [...infra.rulePresets.map((p) => p.circuitId), infra.trapCircuitId]) {
      const net = cast("call", infra.Processor, "netlist(uint256)(bytes)", String(id)).slice(2);
      const r = check(Buffer.from(net, "hex"));
      const onChain = await verifyCircuit(RPC, forAll, id, r);
      assert.ok(onChain.agrees, `circuit ${id}: ${JSON.stringify(onChain)}`);
      assert.equal(onChain.calls, r.states.length);
      const trap = id === infra.trapCircuitId;
      assert.deepEqual(onChain.holds, { AlwaysSell: true, MaxFee: true, FreeBuy: true, FeeNeverRises: !trap }, `circuit ${id}`);

      // step agrees with what both said holds, on samples from every state
      const maxFee = Math.max(r.maxBuy.bps, r.maxSell.bps);
      for (const state of r.states) {
        for (let i = 0; i < 8; i++) {
          const x = random(), a = step(id, state, x);
          if (x & 1) assert.equal(a.allow, 1, `sell denied by step: circuit ${id} state ${state} input ${x}`);
          if (a.allow) assert.ok(a.bps <= maxFee);
          if (!(x & 1) && ((x >> 1) & 63) <= r.freeBuyBucket) assert.equal(a.allow, 1);
        }
      }
      // and on what both said does not
      for (const kind of KINDS) {
        const c = counterexample(r, kind, kind === "MaxFee" ? maxFee : r.freeBuyBucket);
        assert.equal(Boolean(c), trap && kind === "FeeNeverRises", `circuit ${id} ${kind}`);
        if (!c) continue;
        const first = step(id, c.state, c.x), later = step(id, first.next, c.y);
        assert.ok(first.allow && later.allow && later.bps > first.bps);
      }
    }
    // by launch id, computing the check itself
    assert.ok((await verifyOnChain(RPC, { factory: launch.LaunchFactory, forAll }, 0)).agrees);
  } finally {
    anvil.kill();
  }
});
