import test from "node:test";
import assert from "node:assert/strict";
import { StillLocked, lockedTo, roundFor, roundTime, timelock, unlock } from "../web/app/auction/timelock.ts";
import { sealOpening, openOpening, proverPublicKey, endpointId } from "../web/app/auction/seal.ts";

const secret = `0x${"42".repeat(32)}`;
const route = {
  to: endpointId(1952, `0x${"aa".repeat(20)}`), from: endpointId(1952, `0x${"bb".repeat(20)}`),
  ref: `0x${"cc".repeat(32)}`, hub: `0x${"dd".repeat(20)}`,
};
const opening = { price: 600, qty: 150, salt: "12345" };
const now = () => Math.floor(Date.now() / 1000);

test("the round comes after the close", () => {
  for (const end of [1796685133, 1796685134, 1796685135]) {
    const late = roundTime(roundFor(end)) - end;
    assert.ok(late >= 3 && late < 6, String(late));
  }
});

test("a bid cannot be opened before its round, even by the prover", async () => {
  const end = now() + 3600;
  const payload = await timelock(sealOpening(proverPublicKey(secret), route, opening), roundFor(end));
  assert.ok(payload.length / 2 < 16_000, "fits the hub");
  assert.equal(openOpening(secret, route, payload), null, "the prover key alone reads nothing");
  await assert.rejects(unlock(payload, end), StillLocked);
  assert.equal(lockedTo(payload).round, roundFor(end));
});

// needs the drand network
test("after the round the prover opens it; another auction's round is refused", async () => {
  const end = now() - 60;
  const payload = await timelock(sealOpening(proverPublicKey(secret), route, opening), roundFor(end));
  assert.deepEqual(openOpening(secret, route, await unlock(payload, end)), opening);
  assert.equal(await unlock(payload, end + 30), null, "locked to a different close");
  assert.equal(await unlock("0x545302007061", end), null, "not a time-locked file");
});
