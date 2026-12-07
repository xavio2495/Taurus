// writes the vector file shared by the JS and Solidity encoders
import { writeFileSync } from "node:fs";
import { encode } from "./schema.js";

const supply = 10n ** 27n;
const sizes = [0n, 1n, supply >> 41n, supply >> 40n, (supply >> 7n) - 1n, supply >> 7n, supply / 100n, supply / 3n, supply, supply * 5n, supply << 40n];
const ages = [0, 1, 63, 64, 511, 512, 4095, 4096, 2 ** 31, 2 ** 40];
const vectors = [];
for (let i = 0; i < 44; i++) {
  const v = { isSell: i % 2 === 1, amount: sizes[i % sizes.length], age: ages[i % ages.length], volume: sizes[(i * 3 + 2) % sizes.length], supply };
  vectors.push({ ...v, amount: String(v.amount), volume: String(v.volume), supply: String(supply), features: encode(v) });
}
// one array per column: easy to load from Solidity tests
const columns = Object.fromEntries(Object.keys(vectors[0]).map((k) => [k, vectors.map((v) => v[k])]));
writeFileSync(new URL("./vectors.json", import.meta.url), JSON.stringify(columns) + "\n");
