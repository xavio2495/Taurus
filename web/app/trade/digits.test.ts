import test from "node:test";
import assert from "node:assert/strict";
import { digits } from "./digits.ts";

test("six significant digits, cut down, no trailing zeros", () => {
  assert.equal(digits("971.745168422171223890"), "971.745");
  assert.equal(digits("485.872999999999999999"), "485.872");
  assert.equal(digits("0.000000998209999"), "0.000000998209");
  assert.equal(digits("1234567.89"), "1234567");
  assert.equal(digits("250.000000000000000000"), "250");
  assert.equal(digits("0"), "0");
});
