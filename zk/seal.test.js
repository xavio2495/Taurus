import test from "node:test";
import assert from "node:assert/strict";
import { proverPublicKey, sealOpening, openOpening, sealReceipt, openReceipt, endpointId } from "../web/app/auction/seal.ts";

const secret = `0x${"42".repeat(32)}`;
const route = {
  to: endpointId(1952, `0x${"aa".repeat(20)}`), from: endpointId(1952, `0x${"bb".repeat(20)}`),
  ref: `0x${"cc".repeat(32)}`, hub: `0x${"dd".repeat(20)}`,
};
const opening = { price: 4095, qty: 255, salt: String(2n ** 247n + 5n) };

test("a sealed opening opens only with the prover key, on its own route, untampered", () => {
  const payload = sealOpening(proverPublicKey(secret), route, opening);
  assert.deepEqual(openOpening(secret, route, payload), opening);
  // fixed length whatever the bid
  assert.equal(sealOpening(proverPublicKey(secret), route, { price: 1, qty: 1, salt: "0" }).length, payload.length);
  assert.equal(openOpening(`0x${"43".repeat(32)}`, route, payload), null);
  for (const [key, other] of [["to", route.from], ["from", route.to], ["ref", `0x${"ce".repeat(32)}`], ["hub", `0x${"de".repeat(20)}`]])
    assert.equal(openOpening(secret, { ...route, [key]: other }, payload), null, key);
  // one flipped bit anywhere: header, slot or content
  for (const byte of [3, 4, 40, 70, 93, 101, 149, payload.length / 2 - 2]) {
    const bytes = Buffer.from(payload.slice(2), "hex");
    bytes[byte] ^= 1;
    assert.equal(openOpening(secret, route, `0x${bytes.toString("hex")}`), null, `byte ${byte}`);
  }
  assert.equal(openOpening(secret, route, "0x5453"), null);
});

test("a receipt opens only with the bid's salt, on its own route", () => {
  const receipt = { price: 600, lots: 150, settledIn: `0x${"ab".repeat(32)}` };
  const payload = sealReceipt(opening.salt, route, receipt);
  assert.deepEqual(openReceipt(opening.salt, route, payload), receipt);
  assert.equal(openReceipt("1", route, payload), null);
  assert.equal(openReceipt(opening.salt, { ...route, ref: `0x${"00".repeat(32)}` }, payload), null);
  // an opening is not mistaken for a receipt
  assert.equal(openReceipt(opening.salt, route, sealOpening(proverPublicKey(secret), route, opening)), null);
});
