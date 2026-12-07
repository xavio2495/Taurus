// Feature schema 1: the only things a rule can see. The hook and the checker must encode identically.
// Input bits, LSB first: [0] isSell, [1..6] amount bucket, [7..11] age bucket, [12..17] volume bucket.
// Output bits: [0] allow, [1..3] fee tier when allowed, deny reason code when not.
export const SCHEMA_ID = 1;
export const N_IN = 18;
export const N_OUT = 4;
export const FEE_BPS = [0, 25, 50, 100, 200, 300, 1000, 9000];

const bitLength = (x) => (x === 0n ? 0 : x.toString(2).length);
// Bucket b > 0 means supply * 2^(b-41) <= x < supply * 2^(b-40); 0 means below supply * 2^-40.
export const shareBucket = (x, supply) => Math.min(63, bitLength((BigInt(x) << 40n) / BigInt(supply)));
export const ageBucket = (seconds) => Math.min(31, bitLength(BigInt(seconds)));

// amount = token units moved by this swap; volume = token units moved by all earlier swaps.
export function encode({ isSell, amount, age, volume, supply }) {
  return (isSell ? 1 : 0) | (shareBucket(amount, supply) << 1) | (ageBucket(age) << 7) | (shareBucket(volume, supply) << 12);
}
export const fields = (x) => ({ isSell: x & 1, amount: (x >> 1) & 63, age: (x >> 7) & 31, volume: (x >> 12) & 63 });
