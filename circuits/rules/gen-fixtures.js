// writes the netlists and reference beats the Solidity tests use
import { writeFileSync } from "node:fs";
import { build, reference } from "./rules.js";

export function fixtures() {
  const out = { honest: "0x" + build().bytes.toString("hex"), trap: "0x" + build(true).bytes.toString("hex"), state: [], x: [], next: [], out: [] };
  for (let i = 0; i < 64; i++) {
    const state = [0, 1, 3, 7][i % 4], x = (i * 40503 + 17 * i * i) % (1 << 18);
    const r = reference(state, x);
    out.state.push(state); out.x.push(x); out.next.push(r.next); out.out.push(r.out);
  }
  return JSON.stringify(out) + "\n";
}
export const path = new URL("../../contracts/test/fixtures/rules.json", import.meta.url);
if (process.argv[1]?.endsWith("gen-fixtures.js")) writeFileSync(path, fixtures());
