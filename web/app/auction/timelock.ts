// Outer layer of a sealed bid: encrypted to a future round of drand's quicknet network (tlock), so that nobody,
// the prover included, can read it before bidding closes. It opens with that round's threshold signature.
import tlock from "tlock-js";
import { bytesToHex, hexToBytes, type Hex } from "viem";

const { timelockEncrypt, timelockDecrypt, mainnetClient, defaultChainInfo, Buffer } = tlock;
// a TapeSend public payload (TAP-10 §15.2) whose content is the time-locked file
const HEAD = "0x54530200";
// the round is published a little after the close, so no block that still takes bids can follow it
const MARGIN = 3;

export const roundFor = (commitEnd: bigint | number) =>
  Math.ceil((Number(commitEnd) + MARGIN - defaultChainInfo.genesis_time) / defaultChainInfo.period) + 1;
export const roundTime = (round: number) => defaultChainInfo.genesis_time + (round - 1) * defaultChainInfo.period;

// encryption needs only the network's public key, which is pinned here, so it cannot fail for lack of network
const offline = { chain: () => ({ info: async () => defaultChainInfo }) } as unknown as ReturnType<typeof mainnetClient>;

export async function timelock(sealed: Hex, round: number): Promise<Hex> {
  const file = await timelockEncrypt(round, Buffer.from(hexToBytes(sealed)), offline);
  return `${HEAD}${bytesToHex(new TextEncoder().encode(file)).slice(2)}`;
}

/** The round and network a time-locked payload names, or null if it is not one. */
export function lockedTo(payload: Hex): { round: number; chain: string; file: string } | null {
  if (!payload.startsWith(HEAD) || payload.length > 2 * 16_000) return null;
  const file = new TextDecoder().decode(hexToBytes(`0x${payload.slice(HEAD.length)}`));
  try {
    const stanza = /^-> tlock (\d+) ([0-9a-f]{64})$/m.exec(atob(file.replace(/-----[^\n]*-----/g, "").replace(/\s/g, "")));
    return stanza && { round: Number(stanza[1]), chain: stanza[2], file };
  } catch {
    return null;
  }
}

export class StillLocked extends Error {}

/**
 * The sealed payload inside a message, for an auction closing at `commitEnd`: null unless it is locked to exactly
 * that round of quicknet. A payload sealed without a time lock is passed through (only its sender gave something
 * up). Throws StillLocked while the round is not out.
 */
export async function unlock(payload: Hex, commitEnd: bigint | number): Promise<Hex | null> {
  if (payload.startsWith("0x54530201")) return payload;
  const locked = lockedTo(payload);
  if (!locked || locked.round !== roundFor(commitEnd) || locked.chain !== defaultChainInfo.hash) return null;
  if (Date.now() / 1000 < roundTime(locked.round)) throw new StillLocked(`the bids are time-locked until drand round ${locked.round}`);
  // the library prints every signature it fetches
  const log = console.log;
  console.log = () => {};
  try {
    return bytesToHex(await timelockDecrypt(locked.file, mainnetClient()));
  } catch (e) {
    // the network is behind or unreachable: that is not this message's fault
    if (/early|fetch|HTTP|network|404|425|Not Found/i.test((e as Error).message)) throw new StillLocked((e as Error).message);
    return null;
  } finally {
    console.log = log;
  }
}
