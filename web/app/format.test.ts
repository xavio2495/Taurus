import assert from "node:assert/strict";
import { test } from "node:test";
import { firstSentence } from "./format.ts";

test("a card previews the first sentence only", () => {
  assert.equal(firstSentence("Northern lights. A second one."), "Northern lights.");
  assert.equal(firstSentence("Version 2.5 is here! More."), "Version 2.5 is here!");
  assert.equal(firstSentence("no full stop at all"), "no full stop at all");
  assert.equal(firstSentence("静かな湖。次の文。"), "静かな湖。");
  assert.equal(firstSentence(undefined), "");
});
