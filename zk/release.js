// The files behind the verifier deployed on testnet: downloaded when missing, and refused unless they match.
// Phase 1 is the public Hermez powers of tau (54 contributions and a beacon), taken from its own host and
// checked against the hash the snarkjs project publishes. Phase 2 of the testnet key had a single contributor.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, renameSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const RELEASE = "https://github.com/xavio2495/Taurus/releases/download/auction-keys-1952-v3";
const SHA256 = {
  "auction.zkey": "b99efefb5bd834e5440f4e8970e6af91788d22b729128524203c306f97a3358f",
  "auction.wasm": "987c4b2dcdc728d112cd51b4adc7af9a7e51da180892f626f71c56e321e1281a",
};
const PTAU_URL = "https://circom.info/powersOfTau28_hez_final_16.ptau";
const PTAU_BLAKE2B =
  "6a6277a2f74e1073601b4f9fed6e1e55226917efb0f0db8a07d98ab01df1ccf43eb0e8c3159432acd4960e2f29fe84a4198501fa54c8dad9e43297453efec125";

export async function digest(file, algorithm = "sha256") {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function download(url, file, expected, algorithm = "sha256") {
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) {
    console.error(`downloading ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    await writeFile(`${file}.part`, res.body);
    renameSync(`${file}.part`, file);
  }
  if (expected && (await digest(file, algorithm)) !== expected) throw new Error(`${file} does not match ${algorithm} ${expected}; delete it and retry`);
  return file;
}

/** the release asset `name` at `file`, checked against its pinned hash */
export const asset = (name, file) => download(`${RELEASE}/${name}`, file, SHA256[name]);
export const powersOfTau = (file) => download(PTAU_URL, file, PTAU_BLAKE2B, "blake2b512");
