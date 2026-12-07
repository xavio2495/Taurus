// Gas table, written to deployments/gas-1952.json.
//   node script/gas.mjs
// Deploy and tape-out rows are receipts of the last infrastructure broadcast (whole transactions).
// Launch, buy and sell rows are receipts of a testnet journey (JOURNEY=path to its broadcast file).
// Auction rows are execution gas from the contract tests on a testnet fork, and need
// `npm run build && npm run fixtures` in zk/ first.
// Bond rows are receipts of a testnet bond journey (BOND_JOURNEY=path to its broadcast file).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

const root = new URL("../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(path.startsWith("/") ? path : new URL(path, root)));
const RPC = process.env.RPC_URL ?? "https://testrpc.xlayer.tech";

const addresses = read("deployments/1952.json");
const nameOf = (a) => Object.keys(addresses).find((k) => String(addresses[k]).toLowerCase() === a.toLowerCase());
const { transactions, receipts } = read("broadcast/DeployInfra.s.sol/1952/run-latest.json");
const gasOf = new Map(receipts.map((r) => [r.transactionHash, Number(r.gasUsed)]));

const rows = [];
const circuits = ["honest rule", "trap rule", "clearing", "funding"];
let staged = 0;
for (const t of transactions) {
  const gas = gasOf.get(t.hash);
  assert(gas, `no receipt for ${t.hash}`);
  if (t.transactionType === "CREATE") rows.push({ action: `deploy ${nameOf(t.contractAddress)}`, gas, tx: t.hash });
  else if (t.function.startsWith("stage(")) staged += gas;
  else {
    assert(t.function.startsWith("tapeout"), t.function);
    rows.push({ action: `tape out ${circuits.shift()}`, gas: gas + staged, tx: t.hash, ...(staged && { staged: true }) });
    staged = 0;
  }
}
assert.equal(circuits.length, 0, "tape-outs missing");

const journey = read(process.env.JOURNEY ?? "broadcast/Journey.s.sol/1952/run-latest.json");
const used = new Map(journey.receipts.map((r) => [r.transactionHash, Number(r.gasUsed)]));
const calls = (fn) => journey.transactions.filter((t) => t.function?.startsWith(`${fn}(`));
for (const [action, tx] of [
  ["launch a token and open its pool", calls("launch")[0]],
  ["buy through the rule hook", calls("swap")[0]],
  ["sell through the rule hook", calls("swap")[1]],
]) {
  assert(tx && used.get(tx.hash), `journey has no receipt for: ${action}`);
  rows.push({ action, gas: used.get(tx.hash), tx: tx.hash });
}

const report = JSON.parse(execFileSync("forge",
  ["test", "--match-contract", "OpeningAuction", "--match-test", "test_sealedSettleAndClaims", "--gas-report", "--json", "--fork-url", RPC],
  { cwd: root, maxBuffer: 1 << 24 }));
for (const [contract, fn, action] of [
  ["OpeningAuction", "commit", "commit a bid"],
  ["OpeningAuction", "settle", "settle (16 bids)"],
  ["ClearingVerifier", "verifyProof", "verify the clearing proof"],
  ["OpeningAuction", "claim", "claim"],
]) {
  const c = report.find((r) => r.contract.endsWith(`:${contract}`));
  const [, stats] = Object.entries(c.functions).find(([sig]) => sig.startsWith(`${fn}(`));
  // settle is also called once expecting a revert, so take the successful (largest) call
  rows.push({ action, gas: fn === "settle" ? stats.max : stats.median, source: "test on a testnet fork" });
}

const bond = read(process.env.BOND_JOURNEY ?? "broadcast/BondJourney.s.sol/1952/run-latest.json");
const paid = new Map(bond.receipts.map((r) => [r.transactionHash, Number(r.gasUsed)]));
for (const [fn, action] of [
  ["post", "bond a claim on the card"],
  ["commit", "commit a refutation"],
  ["refute", "refute a false claim (rule run twice)"],
]) {
  const tx = bond.transactions.find((t) => t.function?.startsWith(`${fn}(`));
  assert(tx && paid.get(tx.hash), `bond journey has no receipt for: ${action}`);
  rows.push({ action, gas: paid.get(tx.hash), tx: tx.hash });
}

// one run of the honest rule, which every swap through the hook pays for
const step = execFileSync("cast", ["estimate", "--rpc-url", RPC, addresses.Processor,
  "step(uint256,bytes,bytes)", String(addresses.honestCircuitId), "0x00", "0x000000"]);
rows.push({ action: "run the honest rule once (step, 102 NAND)", gas: Number(step), source: "estimate on testnet, whole call" });

writeFileSync(new URL("deployments/gas-1952.json", root), `${JSON.stringify({ chainId: 1952, rows }, null, 2)}\n`);
console.table(rows.map(({ action, gas }) => ({ action, gas })));
