// The operator's prover, left running: node prover.js
// Watches the demo auction and every auction of the launch factory; once bidding closes it runs settle.js, which
// opens the sealed bids, settles and sends the receipts. Env: RPC, KEY_FILE (PRIVATE_KEY=…, pays the gas),
// SECRET_FILE (the prover's X25519 secret), LOCK_FILE (held while the key sends), INTERVAL seconds. Logs to ~/.cache/taurus-logs/prover.log.
// A missed auction is not lost: its bidders reveal and anyone settles it with settle-stalled.sh.
import { execFile } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { promisify } from "node:util";
import { createPublicClient, http, parseAbi } from "viem";
import { auctionAbi } from "../web/app/auction/bidder.ts";
import { proverPublicKey } from "../web/app/auction/seal.ts";

const RPC = process.env.RPC ?? "https://testrpc.xlayer.tech";
const KEYS = `${homedir()}/.cache/taurus-keys`;
const LOGS = `${homedir()}/.cache/taurus-logs`;
mkdirSync(LOGS, { recursive: true });
const log = (line) => {
  const entry = `${new Date().toISOString()} ${line}`;
  console.log(entry);
  appendFileSync(`${LOGS}/prover.log`, `${entry}\n`);
};

const keyFile = process.env.KEY_FILE ?? `${homedir()}/projects/taurus/.env`;
const KEY = `0x${/^(?:PRIVATE_)?KEY=["']?(?:0x)?([0-9a-fA-F]{64})/m.exec(readFileSync(keyFile, "utf8"))[1]}`;
const PROVER_SECRET = readFileSync(process.env.SECRET_FILE ?? `${KEYS}/prover.secret`, "utf8").trim();
const ourKey = proverPublicKey(PROVER_SECRET);
const LOCK = process.env.LOCK_FILE ?? `${KEYS}/keyB.lock`;

const client = createPublicClient({ transport: http(RPC) });
const factoryAbi = parseAbi([
  "function count() view returns (uint256)",
  "function getLaunch(uint256) view returns ((address token, address quote, address launcher, address auction, uint256 circuitId, bytes32 netlistHash, bytes32 poolId))",
]);
const record = (name) => JSON.parse(readFileSync(new URL(`../contracts/deployments/${name}.json`, import.meta.url)));

const finished = new Set(); // nothing left for the prover to do
const said = new Map(); // so a repeating problem is logged once

async function auctions() {
  // read each time, so a redeploy is picked up without a restart
  const { OpeningAuction, ClearingVerifier } = record("1952");
  const { LaunchFactory } = record("1952-launch");
  const count = await client.readContract({ address: LaunchFactory, abi: factoryAbi, functionName: "count" });
  const launched = await Promise.all(Array.from({ length: Number(count) }, (_, i) =>
    client.readContract({ address: LaunchFactory, abi: factoryAbi, functionName: "getLaunch", args: [BigInt(i)] })));
  const all = [OpeningAuction, ...launched.map((l) => l.auction)].filter((a) => a && !/^0x0{40}$/.test(a));
  return { all, verifier: ClearingVerifier.toLowerCase() };
}

async function tick() {
  const { all, verifier } = await auctions();
  const { timestamp: now } = await client.getBlock();
  for (const address of all.filter((a) => !finished.has(a))) {
    const read = (functionName) => client.readContract({ address, abi: auctionAbi, functionName });
    const [config, settled] = await Promise.all([read("getConfig"), read("settled")]);
    const skip = settled ? "already settled"
      : config.proverKey !== ourKey ? "sealed to another prover"
      : config.verifier.toLowerCase() !== verifier ? "uses a verifier this proving key does not match"
      : now >= config.proveEnd ? "the proof deadline passed; it is for the reveal fallback now"
      : null;
    if (skip) {
      finished.add(address);
      log(`${address}: ${skip}`);
      continue;
    }
    if (now < config.commitEnd) continue;
    try {
      // the lock keeps other users of this key from taking the same nonce
      const { stdout, stderr } = await promisify(execFile)(
        "flock", [LOCK, process.execPath, "--max-old-space-size=2048", new URL("./settle.js", import.meta.url).pathname, address],
        { env: { ...process.env, RPC, KEY, PROVER_SECRET }, timeout: 300_000 });
      if (/receipt for bid/.test(stderr)) log(`${address}: ${stderr.match(/receipt for bid.*/g).join("; ")}`);
      log(`${address}: settled ${stdout.trim()}`);
      finished.add(address);
    } catch (e) {
      // retried on the next tick until the proof deadline
      const why = (/Error: (.*)/.exec(e.stderr ?? "")?.[1] ?? e.message.split("\n")[0]).slice(0, 300);
      if (said.get(address) !== why) log(`${address}: not settled: ${why}`);
      said.set(address, why);
    }
  }
}

log(`prover up, key ${ourKey}`);
for (;;) {
  await tick().catch((e) => log(`could not read the chain: ${e.message.split("\n")[0]}`));
  await new Promise((r) => setTimeout(r, 1000 * Number(process.env.INTERVAL ?? 15)));
}
