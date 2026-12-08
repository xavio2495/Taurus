// The personal pages on a local fork: my tokens (set details once, release a bond), my bids (a sealed bid, then
// claim it back once void; a sealed bid settled by the prover with its receipt; a revealed bid settled without
// one), the wallet page, and a switch to another account. The settling needs `npm ci` in ../zk, the published
// proving files (downloaded once) and the real drand network, so it takes a few minutes. Setup as in e2e-fork.mjs, then: node e2e-me.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { parseAbi, parseEther, parseEventLogs } from "viem";
import { RPC, SHOTS, as, client, deployments, start } from "./e2e-fork.mjs";
import { proverPublicKey } from "./app/auction/seal.ts";

const { LaunchFactory, LaunchBond } = deployments("1952-launch");
const { rulePresets, trapCircuitId } = deployments("1952");
const ZERO = "0x0000000000000000000000000000000000000000";
const abi = parseAbi([
  "struct P { uint256 lot; uint256 tick; uint256 supplyLots; uint256 reservePrice; uint256 minDepositTicks; uint256 forfeitBps; uint256 commitEnd; uint256 proveEnd; uint256 revealEnd; uint256 voidAt; }",
  "function launch(string, string, uint256, uint256, address, int24) returns (uint256, address)",
  "function launchWithAuction(string, string, uint256, uint256, address, P) returns (uint256, address, address)",
  "event Launched(uint256 indexed id, address indexed token, address indexed launcher, address auction, uint256 circuitId, bytes32 netlistHash)",
  "function post(uint256, uint8, uint16, address, uint256) payable returns (uint256)",
]);
const mined = async (hash) => {
  await client.mine({ blocks: 1 });
  return client.waitForTransactionReceipt({ hash });
};

const me = await as("0x00000000000000000000000000000000000a11ce");
await client.setBalance({ address: me, value: parseEther("5") });
const write = (address, functionName, args, value) => client.writeContract({ account: me, address, abi, functionName, args, value }).then(mined);
const launched = async (name, symbol, circuit) => {
  const receipt = await write(LaunchFactory, "launch", [name, symbol, 10n ** 27n, circuit, ZERO, 138180]);
  return parseEventLogs({ abi, eventName: "Launched", logs: receipt.logs })[0].args.id;
};
const own = await launched("My Own Coin", "OWN", BigInt(rulePresets[1].circuitId));
await write(LaunchBond, "post", [own, 0, 0, ZERO, parseEther("0.01")], parseEther("0.01"));
const now = (await client.getBlock()).timestamp;
const sale = await write(LaunchFactory, "launchWithAuction", ["Trap Sale", "TSALE", 10n ** 24n, BigInt(trapCircuitId), ZERO, {
  lot: 10n ** 21n, tick: 10n ** 10n, supplyLots: 300n, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
  commitEnd: now + 3600n, proveEnd: now + 7200n, revealEnd: now + 93600n, voidAt: now + 180000n,
}]);
const saleId = parseEventLogs({ abi, eventName: "Launched", logs: sale.logs })[0].args.id;

// Two more sales for the settled paths. A factory auction pins the operator's prover key, whose secret no test
// may hold, so on the fork each gets a throwaway key written into its config (storage slot 4).
const PROVER_SECRET = `0x${"42".repeat(32)}`;
const real = BigInt(Math.floor(Date.now() / 1000));
await client.mine({ blocks: 1 });
const sales = [];
for (const [name, symbol] of [["Proved Sale", "PRVD"], ["Shown Sale", "SHWN"]]) {
  const receipt = await write(LaunchFactory, "launchWithAuction", [name, symbol, 10n ** 24n, BigInt(rulePresets[0].circuitId), ZERO, {
    lot: 10n ** 21n, tick: 10n ** 10n, supplyLots: 300n, reservePrice: 100n, minDepositTicks: 1000n, forfeitBps: 1000n,
    commitEnd: real + 150n, proveEnd: real + 850n, revealEnd: real + 87_300n, voidAt: real + 173_800n,
  }]);
  const { id, auction } = parseEventLogs({ abi, eventName: "Launched", logs: receipt.logs })[0].args;
  await client.setStorageAt({ address: auction, index: "0x4", value: proverPublicKey(PROVER_SECRET) });
  sales.push({ id, auction, symbol });
}
const [proved, shown] = sales;
// anvil's public development account pays for the settlements
const settle = (auction) => execFileSync(process.execPath, ["--max-old-space-size=2048", "--dns-result-order=ipv4first", "../zk/settle.js", auction], {
  env: { ...process.env, RPC, PROVER_SECRET, KEY: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" },
  encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 240_000,
});

const { page, problems, url, appears, stop } = await start(me, 900_000);
const bidOn = async (id) => {
  await page.goto(`${url}/trade?id=${id}`);
  await appears(page.getByRole("button", { name: "Commit bid" }), 60_000);
  await page.getByLabel(/Highest price per/).fill("0.000000002");
  await page.getByLabel(/to buy$/).fill("2000");
  await page.getByLabel(/Deposit, in/).fill("0.01");
  await page.getByRole("button", { name: "Commit bid" }).click();
  await appears(page.getByText(/Bid committed/), 60_000);
};
// the panel of one auction on /my-bids
const panel = (symbol) => page.locator("main li").filter({ has: page.getByRole("link", { name: `${symbol} auction` }) }).first();
// another account on the same browser, switched the way a wallet announces it
await page.addInitScript(() => {
  const inner = window.ethereum;
  const listeners = new Set();
  let other;
  window.ethereum = {
    request: (call) => (other && /eth_(request)?[aA]ccounts/.test(call.method) ? Promise.resolve([other]) : inner.request(call)),
    on: (event, f) => event === "accountsChanged" && listeners.add(f),
    removeListener: (event, f) => listeners.delete(f),
  };
  window.switchAccount = (address) => {
    other = address;
    listeners.forEach((f) => f([address]));
  };
});
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
try {
  await page.goto(`${url}/my-tokens`);
  await appears(page.getByRole("heading", { name: "My Own Coin" }));
  await appears(page.getByText("All lines proved").first());
  await appears(page.getByText(/0\.01 OKB on “You can always sell\.”/));
  assert.equal(await page.getByRole("button", { name: "Release" }).count(), 0, "no release inside the window");
  const card = page.getByRole("listitem").filter({ hasText: "My Own Coin" });
  await card.getByText("Set picture and description").click();
  await card.getByLabel("Description").fill("written once");
  await card.getByRole("button", { name: "Save for good" }).click();
  await card.getByText("Set picture and description").waitFor({ state: "detached", timeout: 60_000 });
  await shot("my-tokens");

  // bids on the two settled paths go first: their bidding closes in real time
  await bidOn(proved.id);
  await bidOn(shown.id);

  // a sealed bid, placed the way a visitor would
  await page.goto(`${url}/trade?id=${saleId}`);
  await appears(page.getByRole("button", { name: "Commit bid" }));
  await page.getByLabel(/Highest price per/).fill("0.000000002");
  await page.getByLabel(/to buy$/).fill("2000");
  await page.getByLabel(/Deposit, in/).fill("0.01");
  await page.getByRole("button", { name: "Commit bid" }).click();
  await appears(page.getByText(/Bid committed/));

  await page.goto(`${url}/my-bids`);
  await appears(panel("TSALE").getByText(/Deposit 0\.01 OKB, 2000 .*TSALE.* at up to/), 90_000);
  await appears(panel("TSALE").getByText("Bidding open"));
  await appears(panel("TSALE").getByText("Some swaps pay a 90% fee."));
  await shot("my-bids");

  await page.goto(`${url}/wallet`);
  await appears(page.getByText("Payment token"));
  await appears(page.getByRole("heading", { name: "For agents" }));
  // balances and holdings really load: the bid's deposit has left this wallet
  await appears(page.locator("main dd").first().filter({ hasText: /^9\.9/ }), 90_000);
  await appears(page.getByText("No tokens from Taurus launches."), 90_000);
  await shot("wallet");

  // switching accounts re-reads every page and leaves nothing of the last one behind
  const other = await as("0x0000000000000000000000000000000000000b0b");
  await client.setBalance({ address: other, value: parseEther("3") });
  for (const [path, mine, theirs] of [
    ["my-tokens", page.getByRole("heading", { name: "My Own Coin" }), page.getByText("You have not launched a token")],
    ["my-bids", page.getByRole("link", { name: "TSALE auction" }), page.getByText("No bids from this wallet")],
    ["wallet", page.locator("main dd").filter({ hasText: /^9\.9/ }), page.locator("main dd").filter({ hasText: /^3\.00/ })],
  ]) {
    await page.goto(`${url}/${path}`);
    await appears(mine, 90_000);
    await page.evaluate((a) => window.switchAccount(a), other);
    await appears(theirs, 90_000);
    assert.equal(await mine.count(), 0, `${path} still shows the previous account`);
  }

  // a sealed bid the prover settles: bidding closes, the drand round comes out, and the receipt arrives
  const wait = Number(real) + 158 - Math.floor(Date.now() / 1000);
  if (wait > 0) await page.waitForTimeout(wait * 1000);
  await client.mine({ blocks: 1 });
  assert.match(settle(proved.auction), /"status":"success"/);
  await page.goto(`${url}/my-bids`);
  await appears(panel("PRVD").getByText("Won 2000"), 90_000);
  await appears(panel("PRVD").getByText("Receipt from the prover"), 90_000);
  await shot("my-bids-settled");
  await panel("PRVD").getByRole("button", { name: "Claim" }).click();
  await appears(panel("PRVD").getByText("Claimed"), 60_000);

  // nobody proves the other: it is revealed from My bids, then anyone settles it
  await client.setNextBlockTimestamp({ timestamp: real + 900n });
  await client.mine({ blocks: 1 });
  await page.goto(`${url}/my-bids`);
  await panel("SHWN").getByRole("button", { name: "Reveal" }).click({ timeout: 90_000 });
  await appears(panel("SHWN").getByText("Revealed."), 60_000);
  await shot("my-bids-reveal");
  await client.setNextBlockTimestamp({ timestamp: real + 87_400n });
  await client.mine({ blocks: 1 });
  assert.match(settle(shown.auction), /"status":"success"/);
  await page.goto(`${url}/my-bids`);
  await appears(panel("SHWN").getByText("Won 2000"), 90_000);
  assert.equal(await panel("SHWN").getByText("Receipt from the prover").count(), 0, "no receipt without the prover");

  // past the bond window and the auction's void time, by the chain's clock
  await client.increaseTime({ seconds: 120_000 });
  await client.mine({ blocks: 1 });
  await page.goto(`${url}/my-tokens`);
  await page.getByRole("button", { name: "Release" }).click({ timeout: 60_000 });
  await appears(page.getByText("Taken or returned."));
  await page.goto(`${url}/my-bids`);
  await appears(panel("TSALE").getByText("Void", { exact: true }));
  await panel("TSALE").getByRole("button", { name: "Claim" }).click();
  await appears(panel("TSALE").getByText("Claimed"));

  // nothing of someone else's, and nothing sideways on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["my-tokens", "my-bids", "wallet"]) {
    await page.goto(`${url}/${path}`);
    await page.waitForTimeout(3000);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${path} fits a phone`);
  }
  await shot("wallet-phone");
  assert.deepEqual(problems, []);
  console.log("personal pages e2e ok", SHOTS);
} finally {
  await stop();
}
