// writes the netlists and reference beats the Solidity tests use
import { writeFileSync } from "node:fs";
import { build, reference } from "./rules.js";
import { PRESETS } from "./presets.js";
import { decode } from "../lib/index.js";
import { N_IN } from "./schema.js";

// the honest rule with filler gates in front: same behaviour, the size of a much larger rule
function padded(nand) {
  const art = build(), base = 2 + N_IN, pad = nand - art.nand;
  const u24 = (v) => [v >> 16, (v >> 8) & 255, v & 255];
  const move = (v) => (v < base ? v : v + pad);
  const filler = Array.from({ length: pad }, () => [0, ...u24(2), ...u24(3)]).flat();
  const rest = decode(art.bytes, N_IN).flatMap((e) => (e.op ? [1, ...u24(move(e.d))] : [0, ...u24(move(e.a)), ...u24(move(e.b))]));
  return Buffer.from([...filler, ...rest]);
}

export function fixtures() {
  const out = { honest: "0x" + build().bytes.toString("hex"), trap: "0x" + build(true).bytes.toString("hex"), big: "0x" + padded(1500).toString("hex"),
    flat1: "0x" + PRESETS[1].build().bytes.toString("hex"), free: "0x" + PRESETS[2].build().bytes.toString("hex"), state: [], x: [], next: [], out: [] };
  for (let i = 0; i < 64; i++) {
    const state = [0, 1, 3, 7][i % 4], x = (i * 40503 + 17 * i * i) % (1 << 18);
    const r = reference(state, x);
    out.state.push(state); out.x.push(x); out.next.push(r.next); out.out.push(r.out);
  }
  return JSON.stringify(out) + "\n";
}
export const path = new URL("../../contracts/test/fixtures/rules.json", import.meta.url);
if (process.argv[1]?.endsWith("gen-fixtures.js")) writeFileSync(path, fixtures());
