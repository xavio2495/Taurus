// Gate counts, netlist size and the eval gas they imply, for each auction size and funding variant.
import { depthOf, decode } from "../lib/index.js";
import { clearing } from "./clearing.js";

for (const [w, q] of [[16, 16], [12, 12]])
  for (const n of [16, 32])
    for (const funding of [false, true]) {
      const a = clearing({ n, w, q, funding });
      console.log(JSON.stringify({ n, w, q, funding, nand: a.nand, nIn: a.nIn, nOut: a.nOut, bytes: a.bytes.length,
        depth: depthOf(decode(a.bytes, a.nIn), a.nIn, a.nOut), evalGas: 43627 + 2339 * a.nand }));
    }
