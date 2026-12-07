// The auction statement: the openings behind the commitments, run through the funding and clearing
// netlists, give exactly the published price and allocations.
import { poseidon4 } from "poseidon-lite";
import { clearing, fundingCheck, widths } from "../circuits/clearing/clearing.js";
import { netlist2circom } from "./netlist2circom.js";

export const N = 16, W = 12, Q = 8;
export const D = W + Q; // deposit bits, in units of one price tick x one lot
const PER_FIELD = Math.floor(253 / D);
export const DEP_FIELDS = Math.ceil(N / PER_FIELD);
const { s: S } = widths({ n: N, w: W, q: Q, funding: false });

export const netlists = () => ({
  funding: fundingCheck({ w: W, q: Q }),
  clearing: clearing({ n: N, w: W, q: Q, funding: false }),
});

// Public signals, in order: result, commit[N], bidder[N], deposits[DEP_FIELDS], params
//   result = price | alloc_i << (W + i*Q) | valid_i << (W + N*Q + i)      params = reserve | supply << W
//   deposits = D bits per bid, PER_FIELD bids per field element
// commit = 0 marks an empty or excluded slot: no opening is checked and the bid is invalid.
export function circomSource({ funding, clearing }) {
  return `pragma circom 2.1.6;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";

${netlist2circom("Funding", funding)}
${netlist2circom("Clearing", clearing)}
template Auction() {
  signal input commit[${N}];
  signal input bidder[${N}];
  signal input deposits[${DEP_FIELDS}];
  signal input params;
  signal input price[${N}];
  signal input qty[${N}];
  signal input salt[${N}];
  signal output result;

  component clear = Clearing();
  component fund[${N}], priceBits[${N}], qtyBits[${N}], hash[${N}], empty[${N}], depBits[${DEP_FIELDS}];
  for (var f = 0; f < ${DEP_FIELDS}; f++) {
    depBits[f] = Num2Bits(${PER_FIELD * D});
    depBits[f].in <== deposits[f];
  }
  for (var i = 0; i < ${N}; i++) {
    priceBits[i] = Num2Bits(${W}); priceBits[i].in <== price[i];
    qtyBits[i] = Num2Bits(${Q}); qtyBits[i].in <== qty[i];

    hash[i] = Poseidon(4);
    hash[i].inputs[0] <== price[i];
    hash[i].inputs[1] <== qty[i];
    hash[i].inputs[2] <== salt[i];
    hash[i].inputs[3] <== bidder[i];
    (hash[i].out - commit[i]) * commit[i] === 0;
    empty[i] = IsZero(); empty[i].in <== commit[i];

    fund[i] = Funding();
    for (var t = 0; t < ${W}; t++) fund[i].in[t] <== priceBits[i].out[t];
    for (var t = 0; t < ${Q}; t++) fund[i].in[${W} + t] <== qtyBits[i].out[t];
    for (var t = 0; t < ${D}; t++) fund[i].in[${W + Q} + t] <== depBits[i \\ ${PER_FIELD}].out[(i % ${PER_FIELD}) * ${D} + t];

    var base = i * ${W + Q + 1};
    for (var t = 0; t < ${W}; t++) clear.in[base + t] <== priceBits[i].out[t];
    for (var t = 0; t < ${Q}; t++) clear.in[base + ${W} + t] <== qtyBits[i].out[t];
    clear.in[base + ${W + Q}] <== fund[i].out[0] * (1 - empty[i].out);
  }
  component paramBits = Num2Bits(${W + S});
  paramBits.in <== params;
  for (var t = 0; t < ${W + S}; t++) clear.in[${N * (W + Q + 1)} + t] <== paramBits.out[t];

  component packed = Bits2Num(${W + N * Q + N});
  for (var t = 0; t < ${W + N * Q + N}; t++) packed.in[t] <== clear.out[t];
  result <== packed.out;
}
component main {public [commit, bidder, deposits, params]} = Auction();
`;
}

export const commitment = ({ price, qty, salt, bidder }) => poseidon4([price, qty, salt, bidder].map(BigInt));

// bids: up to N of {price, qty, salt, bidder, deposit}; missing, null or {excluded: true} slots are empty
export function witnessInput({ bids, reserve, supply }) {
  const slots = Array.from({ length: N }, (_, i) => (bids[i] && !bids[i].excluded ? bids[i] : null));
  const deposits = Array(DEP_FIELDS).fill(0n);
  slots.forEach((b, i) => {
    if (b) deposits[Math.floor(i / PER_FIELD)] |= BigInt(b.deposit) << BigInt((i % PER_FIELD) * D);
  });
  const field = (f) => slots.map((b) => String(b ? f(b) : 0));
  return {
    commit: field(commitment),
    bidder: field((b) => b.bidder),
    deposits: deposits.map(String),
    params: String(BigInt(reserve) | (BigInt(supply) << BigInt(W))),
    price: field((b) => b.price),
    qty: field((b) => b.qty),
    salt: field((b) => b.salt),
  };
}

export const packResult = ({ price, alloc, valid }) =>
  valid.reduce((acc, v, i) => acc | (BigInt(v) << BigInt(W + N * Q + i)),
    alloc.reduce((acc, a, i) => acc | (BigInt(a) << BigInt(W + i * Q)), BigInt(price)));
