import assert from "node:assert/strict";
import { test } from "node:test";
import { firstSentence, phaseText } from "./format.ts";

test("a card previews the first sentence only", () => {
  assert.equal(firstSentence("Northern lights. A second one."), "Northern lights.");
  assert.equal(firstSentence("Version 2.5 is here! More."), "Version 2.5 is here!");
  assert.equal(firstSentence("no full stop at all"), "no full stop at all");
  assert.equal(firstSentence("静かな湖。次の文。"), "静かな湖。");
  assert.equal(firstSentence(undefined), "");
});

test("a rule phase is counted among the reachable states", () => {
  assert.equal(phaseText(0, [0, 1, 3, 7]), "1 of 4");
  assert.equal(phaseText(7, [0, 1, 3, 7]), "4 of 4");
  assert.equal(phaseText(0, [0]), "1 of 1");
  assert.equal(phaseText(2, [0, 1]), "—");
});
