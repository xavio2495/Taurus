// Needs `npm run build` first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import * as snarkjs from "snarkjs";
import { N, W, Q, witnessInput, packResult } from "./auction.js";
import { referenceClearing } from "../circuits/clearing/reference.js";

const out = new URL("./out/", import.meta.url).pathname;
const wasm = `${out}auction_js/auction.wasm`, zkey = `${out}auction.zkey`;
const vk = JSON.parse(readFileSync(`${out}vk.json`));

// 14 bids and 2 empty slots, with a tie at the margin, one underfunded top bid and one below reserve
const reserve = 100, supply = 600;
const bids = Array.from({ length: 14 }, (_, i) => {
  const price = [900, 800, 700, 500, 500, 500, 400, 300, 200, 150, 120, 110, 105, 50][i];
  const qty = 90 + i;
  return { price, qty, deposit: price * qty - (i === 0 ? 1 : 0), salt: 10n ** 40n + BigInt(i), bidder: 0x1000n + BigInt(i) };
});
const expected = referenceClearing({ bids: bids.map((b) => ({ ...b, funded: b.price * b.qty <= b.deposit })), reserve, supply });

test("prove, verify, and reject any flipped bit", async () => {
  const input = witnessInput({ bids, reserve, supply });
  const t = Date.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, wasm, zkey);
  console.log(`prove ${(Date.now() - t) / 1000}s, ${publicSignals.length} public signals`);
  assert.equal(BigInt(publicSignals[0]), packResult({ price: expected.price, alloc: expected.alloc, valid: expected.valid }));
  assert.deepEqual(expected.valid, [0, ...Array(12).fill(1), 0], "underfunded and below-reserve bids are marked");
  assert.equal(expected.alloc[0], 0, "the underfunded bid must get nothing");
  assert.ok(await snarkjs.groth16.verify(vk, publicSignals, proof));

  // a price bit, an allocation bit, a commitment, a bidder, a deposit, the supply
  const flips = [[0, 0n], [0, BigInt(W + Q)], [1, 0n], [1 + N, 0n], [1 + 2 * N, 0n], [publicSignals.length - 1, BigInt(W)]];
  for (const [i, bit] of flips) {
    const bad = publicSignals.slice();
    bad[i] = String(BigInt(bad[i]) ^ (1n << bit));
    assert.equal(await snarkjs.groth16.verify(vk, bad, proof), false, `signal ${i} bit ${bit}`);
  }
  writeFileSync(`${out}proof.json`, JSON.stringify({ proof, publicSignals }));
});

test("an opening that does not match its commitment has no witness", async () => {
  const input = witnessInput({ bids, reserve, supply });
  input.price[3] = "501";
  await assert.rejects(snarkjs.wtns.calculate(input, wasm, { type: "mem" }));
});

// the circom translation computes what the netlists compute, over many auctions (witness only)
test("circuit result matches the reference on random auctions", async () => {
  let seed = 11;
  const rnd = (m) => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % m; };
  for (let run = 0; run < 100; run++) {
    const bids = Array.from({ length: N }, (_, i) => {
      if (!rnd(8)) return null;
      const price = run % 2 ? 200 + rnd(3) : rnd(2 ** W), qty = rnd(2 ** Q);
      return { price, qty, deposit: Math.max(0, price * qty - (rnd(4) ? 0 : 1)), salt: BigInt(rnd(1e9)), bidder: BigInt(i + 1) };
    });
    const reserve = rnd(201), supply = rnd(N * 2 ** Q);
    const want = referenceClearing({ bids: bids.map((b) => (b ? { ...b, funded: b.price * b.qty <= b.deposit } : { price: 0, qty: 0 })), reserve, supply });
    const w = { type: "mem" };
    await snarkjs.wtns.calculate(witnessInput({ bids, reserve, supply }), wasm, w);
    const [, result] = await snarkjs.wtns.exportJson(w);
    assert.equal(result, packResult(want), `run ${run}`);
  }
});

// an empty or excluded slot (commit = 0) gets nothing, whatever the prover feeds it
test("a slot without a commitment is never allocated, even with a hostile witness", async () => {
  const input = witnessInput({ bids: [{ price: 200, qty: 10, deposit: 2000, salt: 1n, bidder: 1n }], reserve: 100, supply: 4000 });
  for (let i = 1; i < N; i++) {
    input.price[i] = String(2 ** W - 1);
    input.qty[i] = String(2 ** Q - 1);
    input.bidder[i] = "7";
  }
  // every other slot also claims the largest deposit
  input.deposits = [String(BigInt(input.deposits[0]) | ((1n << 240n) - (1n << 20n))), String((1n << 80n) - 1n)];
  const w = { type: "mem" };
  await snarkjs.wtns.calculate(input, wasm, w);
  const [, result] = await snarkjs.wtns.exportJson(w);
  assert.equal(result, packResult({ price: 200, alloc: [10], valid: [1] }));
});

test.after(async () => (await globalThis.curve_bn128?.terminate()));
