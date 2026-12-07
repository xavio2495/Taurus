// Sealed openings and receipts in the TapeSend payload format (TAP-10 §15.3, suite 1) with one key slot.
import { x25519 } from "@noble/curves/ed25519.js";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, hexToBytes, bytesToHex, numberToBytes, bytesToBigInt, toBytes, type Address, type Hex } from "viem";

const HEADER = 93; // magic, version, kind, E, N, D, slot count
const SLOT = 56;
const CONTENT = 35; // price (2), qty (1), salt (32): fixed, so the length says nothing about the bid

export const endpointId = (chainId: number, account: Address): Hex =>
  `0x00000000${chainId.toString(16).padStart(16, "0")}${account.slice(2).toLowerCase()}`;

/** What binds a payload to one sender, recipient, ref and hub. */
export type Route = { to: Hex; from: Hex; ref: Hex; hub: Address };

const bound = (r: Route) => concatBytes([toBytes("TAP-10/X/v2"), hexToBytes(r.to), hexToBytes(r.from), hexToBytes(r.ref), hexToBytes(r.hub)]);
const commitKey = (k: Uint8Array) => sha256(concatBytes([toBytes("TAP-10/commit/v2"), k]));
const wrapKey = (secret: Uint8Array, e: Uint8Array, r: Uint8Array, x: Uint8Array) =>
  hkdf(sha256, secret, toBytes("TAP-10/wrap/v2"), concatBytes([e, r, x]), 32);
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export const proverPublicKey = (secret: Hex): Hex => bytesToHex(x25519.getPublicKey(hexToBytes(secret)));

export type Secret = { price: number; qty: number; salt: string };

function seal(publicKey: Hex, route: Route, content: Uint8Array): Hex {
  const recipient = hexToBytes(publicKey);
  const e = random(32), nonce = random(24), key = random(32);
  const E = x25519.getPublicKey(e);
  const x = bound(route);
  const head = concatBytes([new Uint8Array([0x54, 0x53, 0x02, 0x01]), E, nonce, commitKey(key), new Uint8Array([1])]);
  const kek = wrapKey(x25519.getSharedSecret(e, recipient), E, recipient, x);
  const slot = concatBytes([sha256(recipient).slice(0, 8), xchacha20poly1305(kek, nonce, concatBytes([head, x])).encrypt(key)]);
  const sealed = xchacha20poly1305(key, nonce, concatBytes([head, slot, x])).encrypt(content);
  return bytesToHex(concatBytes([head, slot, sealed]));
}

/** null for anything that is not a well-formed payload of `length` content bytes sealed to this key on this route */
function unseal(secret: Hex, route: Route, payload: Hex, length: number): Uint8Array | null {
  const p = hexToBytes(payload);
  if (p.length !== HEADER + SLOT + length + 16 || p[0] !== 0x54 || p[1] !== 0x53 || p[2] !== 0x02 || p[3] !== 0x01 || p[92] !== 1) return null;
  const r = hexToBytes(secret);
  const R = x25519.getPublicKey(r);
  const E = p.slice(4, 36), nonce = p.slice(36, 60), x = bound(route);
  const head = p.slice(0, HEADER), slot = p.slice(HEADER, HEADER + SLOT);
  try {
    const kek = wrapKey(x25519.getSharedSecret(r, E), E, R, x);
    const key = xchacha20poly1305(kek, nonce, concatBytes([head, x])).decrypt(slot.slice(8));
    if (bytesToHex(commitKey(key)) !== bytesToHex(p.slice(60, 92))) return null;
    return xchacha20poly1305(key, nonce, concatBytes([head, slot, x])).decrypt(p.slice(HEADER + SLOT));
  } catch {
    return null;
  }
}

export const sealOpening = (proverKey: Hex, route: Route, o: Secret): Hex =>
  seal(proverKey, route, concatBytes([numberToBytes(o.price, { size: 2 }), numberToBytes(o.qty, { size: 1 }), numberToBytes(BigInt(o.salt), { size: 32 })]));

export function openOpening(secret: Hex, route: Route, payload: Hex): Secret | null {
  const c = unseal(secret, route, payload, CONTENT);
  return c && { price: Number(bytesToBigInt(c.slice(0, 2))), qty: c[2], salt: bytesToBigInt(c.slice(3)).toString() };
}

// A receipt is sealed to a key derived from the bid's own salt, so reading it needs no published key and no
// wallet signature: whoever holds the opening can read it. What it says is also public on chain.
const receiptSecret = (salt: string): Hex => bytesToHex(sha256(concatBytes([toBytes("taurus receipt"), numberToBytes(BigInt(salt), { size: 32 })])));

export type Receipt = { price: number; lots: number; settledIn: Hex };

export const sealReceipt = (salt: string, route: Route, r: Receipt): Hex =>
  seal(proverPublicKey(receiptSecret(salt)), route, concatBytes([numberToBytes(r.price, { size: 2 }), numberToBytes(r.lots, { size: 1 }), hexToBytes(r.settledIn)]));

export function openReceipt(salt: string, route: Route, payload: Hex): Receipt | null {
  const c = unseal(receiptSecret(salt), route, payload, 35);
  return c && { price: Number(bytesToBigInt(c.slice(0, 2))), lots: c[2], settledIn: bytesToHex(c.slice(3)) };
}
