import test from "node:test";
import assert from "node:assert/strict";
import { ruleOf } from "./find.ts";

const DEMO = "0x00000000000000000000000000000000000000dE";
const list = (...ids: number[]) => ids.map((id) => ({ id, auction: `0x${String(id).repeat(40)}` }));

test("only the demo auction goes without a rule", async () => {
  let reads = 0;
  const launches = async (fresh?: boolean) => (reads++, fresh ? list(1, 2) : list(1));
  assert.equal(await ruleOf(DEMO.toLowerCase(), DEMO, launches), null);
  assert.equal(reads, 0);
  assert.equal((await ruleOf(`0x${"1".repeat(40)}`, DEMO, launches))?.id, 1);
  // made after the list was first read
  assert.equal((await ruleOf(`0x${"2".repeat(40)}`, DEMO, launches))?.id, 2);
  await assert.rejects(ruleOf(`0x${"3".repeat(40)}`, DEMO, launches), /not in the factory's list/);
});
