// A free eth_call `eval` of the clearing circuit on testnet must equal the local evaluation of the same netlist.
//   node --dns-result-order=ipv4first script/check-clearing.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clearing } from "../../circuits/clearing/clearing.js";
import { runVectors, rint, setSeed } from "../../circuits/lib/index.js";

const RPC = process.env.RPC_URL ?? "https://testrpc.xlayer.tech";
const { Processor, clearingCircuitId } = JSON.parse(readFileSync(new URL("../deployments/1952.json", import.meta.url)));
const net = clearing({ n: 16, w: 12, q: 8, funding: false });

const word = (n) => n.toString(16).padStart(64, "0");
const packed = (bits) => {
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((b, i) => (bytes[i >> 3] |= b << (i & 7)));
  return Buffer.from(bytes).toString("hex");
};

setSeed(1952);
const vectors = [Array(net.nIn).fill(0), Array(net.nIn).fill(1), ...Array.from({ length: 6 }, () => Array.from({ length: net.nIn }, () => rint(1)))];
const { out } = runVectors(net, vectors);
for (const [i, bits] of vectors.entries()) {
  const input = packed(bits);
  // eval(uint256,bytes)
  const data = "0x934d06ea" + word(clearingCircuitId) + word(64) + word(input.length / 2) + input.padEnd(Math.ceil(input.length / 64) * 64, "0");
  const res = await fetch(RPC, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: Processor, data }, "latest"] }),
  });
  const { result, error } = await res.json();
  assert.ok(!error, error?.message);
  const length = Number(BigInt("0x" + result.slice(66, 130)));
  assert.equal(result.slice(130, 130 + length * 2), packed(out[i]), `vector ${i}`);
}
console.log(`circuit #${clearingCircuitId}: ${vectors.length} vectors, on-chain eval equals the local netlist`);
