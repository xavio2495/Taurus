// Writes the netlist bytes the contract tests and the deploy script read.
import { mkdirSync, writeFileSync } from "node:fs";
import { build } from "../../circuits/rules/rules.js";
import { PRESETS } from "../../circuits/rules/presets.js";
import { clearing, fundingCheck } from "../../circuits/clearing/clearing.js";

const dir = new URL("../netlists/", import.meta.url);
mkdirSync(dir, { recursive: true });
const all = {
  ...Object.fromEntries(PRESETS.map((p) => [p.key, p.build()])), // honest is the first preset
  trap: build(true),
  clearing: clearing({ n: 16, w: 12, q: 8, funding: false }),
  funding: fundingCheck({ w: 12, q: 8 }),
};
for (const [name, c] of Object.entries(all)) {
  writeFileSync(new URL(`${name}.hex`, dir), "0x" + c.bytes.toString("hex"));
  console.log(name, c.nIn, c.nOut, c.bytes.length, "bytes");
}
