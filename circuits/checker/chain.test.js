import test from "node:test";
import assert from "node:assert/strict";
import { connect, upgradeability } from "./chain.js";

const word = (a) => "0x" + a.replace(/^0x/, "").padStart(64, "0");
// a fake node: answer(url, method, params)
const nodes = (answer) => {
  globalThis.fetch = async (url, { body }) => {
    const { method, params } = JSON.parse(body);
    const result = method === "eth_blockNumber" ? (url === "a" ? "0x10" : "0xf") : answer(url, method, params);
    return { json: async () => (result === null ? { error: { message: "revert" } } : { result }) };
  };
};

test("reads are pinned to one block and must agree on every node", async () => {
  const seen = [];
  nodes((url, method, params) => { seen.push(params.at(-1)); return word(url === "a" ? "1" : "2"); });
  const chain = await connect("a,b");
  await assert.rejects(chain.call("0x1", "0x"), /disagree/);
  assert.deepEqual(seen, ["0xf", "0xf"]);
  await assert.rejects(chain.maybe("0x1", "0x"), /disagree/);
});

test("proxies are reported frozen only when sealed or renounced", async () => {
  const world = ({ slot, owner, sealed }) => nodes((url, method, params) => {
    if (method === "eth_getStorageAt") return word(params[1].startsWith(slot) ? "beef" : "0");
    const data = params[0].data;
    if (data === "0x8da5cb5b") return owner === null ? null : word(owner);
    return sealed ? word("1") : null;
  });
  const run = async (w) => { world(w); return (await upgradeability(await connect("a"), "0x1")).frozen; };
  assert.equal(await run({ slot: "none", owner: null }), true);
  assert.equal(await run({ slot: "0x3608", owner: "abc" }), false);
  assert.equal(await run({ slot: "0x3608", owner: "abc", sealed: true }), true);
  assert.equal(await run({ slot: "0xa3f0", owner: "0" }), true);
  assert.equal(await run({ slot: "0xa3f0", owner: "abc" }), false);
  assert.equal(await run({ slot: "0xa3f0", owner: null }), false);
});
