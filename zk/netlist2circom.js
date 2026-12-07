// Mechanical translation of TAP-02 netlist bytes (NAND only) into a circom template:
// one constraint per two-input NAND, none per NOT (it is linear).
import { createHash } from "node:crypto";
import { decode } from "../circuits/lib/index.js";

export function netlist2circom(name, { bytes, nIn, nOut }) {
  const els = decode(bytes, nIn);
  const expr = ["0", "1", ...Array.from({ length: nIn }, (_, i) => `in[${i}]`)];
  let body = "", gates = 0;
  for (const e of els) {
    if (e.op !== 0) throw new Error("only combinational netlists can be proved");
    if (e.a === e.b) {
      // keep expressions short: NOT of a NOT is the original signal
      const x = expr[e.a], inner = /^\(1 - (.*)\)$/.exec(x);
      expr.push(inner ? inner[1] : `(1 - ${x})`);
    } else {
      body += `  g[${gates}] <== 1 - ${expr[e.a]} * ${expr[e.b]};\n`;
      expr.push(`g[${gates++}]`);
    }
  }
  const outs = expr.slice(expr.length - nOut).map((x, i) => `  out[${i}] <== ${x};\n`).join("");
  const sha = createHash("sha256").update(bytes).digest("hex");
  return `// netlist sha256 ${sha}
template ${name}() {
  signal input in[${nIn}];
  signal output out[${nOut}];
  signal g[${gates}];
${body}${outs}}
`;
}
