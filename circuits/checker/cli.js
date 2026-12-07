// usage: node checker/cli.js honest|trap|<netlist file> [expected sha256]
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { check } from "./check.js";
import { render } from "./card.js";
import { build } from "../rules/rules.js";

const [what, expected] = process.argv.slice(2);
if (!what) throw new Error("usage: node checker/cli.js honest|trap|<netlist file> [sha256]");
const bytes = what === "honest" || what === "trap" ? build(what === "trap").bytes : readFileSync(what);
const sha = createHash("sha256").update(bytes).digest("hex");
if (expected && expected !== sha) { console.error(`hash mismatch: got ${sha}`); process.exit(2); }
const t = performance.now();
const result = check(bytes);
console.log(`netlist sha256 ${sha}\n${render(result)}\n(${(performance.now() - t).toFixed(0)} ms)`);
