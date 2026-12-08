// The launcher's page on a local fork: a pool launch of the example rule with a bond, then an uploaded rule
// that has to be taped out, launched with an auction after the page refuses a bad schedule and a bad file.
// Setup as in e2e-fork.mjs, then: node e2e-new.mjs
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { parseAbi } from "viem";
import { SHOTS, client, deployments, start } from "./e2e-fork.mjs";
import { C } from "../circuits/lib/index.js";

const { LaunchFactory, LaunchBond, TokenMetadata } = deployments("1952-launch");
const { Processor, honestCircuitId } = deployments("1952");
const abi = parseAbi([
  "struct Launch { address token; address quote; address launcher; address auction; uint256 circuitId; bytes32 netlistHash; bytes32 poolId; }",
  "function getLaunch(uint256) view returns (Launch)",
  "function count() view returns (uint256)",
  "function claimsOf(uint256) view returns (uint256[])",
  "function nextId() view returns (uint256)",
  "function get(uint256) view returns (bool, string, bytes, string, string)",
]);
const read = (address, functionName, args = []) => client.readContract({ address, abi, functionName, args });

// a rule nobody has taped out: always allow, flat 0.5%
const flat = new C(18);
flat.inputs(18);
const upload = `${SHOTS}/flat.bin`;

const me = "0x00000000000000000000000000000000000ca11e";
const { page, problems, url, appears, stop } = await start(me);
writeFileSync(upload, flat.finalize([1, 0, 1, 0]).bytes);
try {
  const launched = async (n) => {
    await page.getByRole("button", { name: "Create token on testnet" }).click();
    await appears(page.getByText(new RegExp(`Launched #${n} `)), 120_000);
    return read(LaunchFactory, "getLaunch", [n]);
  };
  const count = await read(LaunchFactory, "count");

  // the header's wallet button shows the account and its balance once connected, and opens the faucet link
  await page.goto(url);
  // light unless chosen otherwise, whatever the system says, and the choice survives a reload
  await page.emulateMedia({ colorScheme: "dark" });
  const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  assert.equal(await dark(), false, "light by default");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await page.reload();
  assert.equal(await dark(), true, "the choice is kept");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  const wallet = page.getByRole("button", { name: /0x0000…a11e/i }).last(); // the sidebar card and the one by the trades
  await appears(wallet);
  await wallet.click();
  await appears(page.getByRole("link", { name: "Get testnet OKB" }));
  await page.getByRole("button", { name: "Close" }).click();

  await page.goto(`${url}/new`);
  await appears(page.getByText("All lines proved"));
  await page.getByLabel("Name", { exact: true }).fill("Site Pool");
  await page.getByLabel("Ticker", { exact: true }).fill("SPOOL");
  await page.getByText("Advanced").click();
  await page.getByLabel(/never rises/).fill("0.001");
  await page.getByLabel("Description (optional)").fill("Made by the fork test.");
  // any picture will do: this one is the page itself
  await page.getByLabel(/^Picture/).setInputFiles({ name: "p.png", mimeType: "image/png", buffer: await page.screenshot() });
  await appears(page.locator("form img"));
  await page.screenshot({ path: `${SHOTS}/new-pool.png`, fullPage: true });
  const pool = await launched(count);
  assert.equal(pool.circuitId, BigInt(honestCircuitId), "the existing circuit is reused");
  assert.notEqual(pool.poolId, `0x${"0".repeat(64)}`, "pool open");
  assert.equal((await read(LaunchBond, "claimsOf", [count])).length, 1, "one bond");
  const [isSet, description, picture] = await read(TokenMetadata, "get", [count]);
  assert.ok(isSet && description === "Made by the fork test." && picture.startsWith("0x52494646"), "details saved, picture is WebP");
  await appears(page.locator('[data-sonner-toast][data-type="success"]'));

  await page.getByRole("link", { name: /Open launch/ }).click();
  await page.getByLabel(/^Amount \(/).fill("0.0001", { timeout: 60_000 });
  await page.getByRole("button", { name: "Get quote" }).click();
  await page.getByRole("button", { name: "Confirm buy" }).click({ timeout: 60_000 });
  await appears(page.getByRole("status").filter({ hasText: /^Done:/ }), 90_000);
  await appears(page.getByRole("region", { name: "Trades" }).locator("a", { hasText: "Buy at" }), 90_000);
  // the overview carries the audit, the holders and the on-chain answer
  await page.goto(`${url}/token?id=${count}`);
  await appears(page.getByRole("link", { name: "Liquidity pool" }));
  await appears(page.getByText(/Also verified on chain: \d+ free calls/), 90_000);
  await appears(page.getByText(/(\d+)\/\1 lines proved/));
  await appears(page.getByRole("region", { name: "Rule check" }).getByText("3%", { exact: true }));
  // the same phase, worded the same, on both pages
  const phase = async (label) => {
    const value = page.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");
    await appears(value.filter({ hasText: / of / }), 90_000);
    return value.first().innerText();
  };
  const onToken = await phase(/^Rule phase/);
  // under the chart, the connected wallet sees its own trade
  await page.goto(`${url}/trade?id=${count}`);
  assert.equal(await phase(/^Phase/), onToken);
  await page.getByRole("tab", { name: "Yours" }).click({ timeout: 90_000 });
  await appears(page.getByRole("tabpanel", { name: "Yours" }).locator("a", { hasText: "Buy at" }), 90_000);
  await page.screenshot({ path: `${SHOTS}/overview.png`, fullPage: true });
  await page.goto(`${url}/launch?id=${count}`); // an old link
  await page.waitForURL(/\/trade\?id=/);
  // two tiny buys move the price by next to nothing: the chart must be one labelled level line
  await page.getByLabel(/^Amount \(/).fill("0.000001");
  await page.getByRole("button", { name: "Get quote" }).click();
  await page.getByRole("button", { name: "Confirm buy" }).click({ timeout: 60_000 });
  await appears(page.getByRole("status").filter({ hasText: /^Done:/ }), 90_000);
  await page.goto(`${url}/token?id=${count}`); // the same chart there
  await appears(page.getByRole("img", { name: /^Price from .* OKB per token$/ }), 90_000);
  await page.screenshot({ path: `${SHOTS}/token.png`, fullPage: true });

  // home lists it with its actions; an amount given in the address is only typed in, never quoted or signed
  await page.goto(url);
  await page.getByRole("button", { name: "Actions for SPOOL" }).click({ timeout: 90_000 });
  await appears(page.getByRole("menuitem", { name: "Trade" }));
  await page.screenshot({ path: `${SHOTS}/home-menu.png` });
  await page.goto(`${url}/trade?id=${count}&buy=0.01`);
  await appears(page.getByRole("button", { name: "Get quote" }));
  assert.equal(await page.getByLabel(/^Amount \(/).inputValue(), "0.01");
  assert.equal(await page.getByRole("button", { name: /Confirm/ }).count(), 0, "nothing is quoted or signed by itself");
  await page.goto(`${url}/coins`);
  await appears(page.getByRole("link", { name: "Site Pool" }));
  await page.goto(`${url}/new`);
  await page.getByText("Advanced").click();
  await page.getByLabel(/Your own rule/).setInputFiles({ name: "bad.bin", mimeType: "application/octet-stream", buffer: Buffer.from([2, 0, 0]) });
  await appears(page.getByText(/^Refused:/));
  assert.equal(await page.getByText("Proved:").count(), 0);
  assert.ok(await page.getByRole("button", { name: "Create token on testnet" }).isDisabled());

  await page.getByLabel(/Your own rule/).setInputFiles(upload);
  await appears(page.getByText("Creating will tape it out first"));
  await page.getByLabel("Name", { exact: true }).fill("Site Auction");
  await page.getByLabel("Ticker", { exact: true }).fill("SAUC");
  await page.getByLabel(/sealed auction/).check();
  await page.getByLabel(/Share of supply/).fill("100");
  const circuits = await read(Processor, "nextId");
  await page.getByRole("button", { name: "Create token on testnet" }).click();
  await appears(page.getByText("The share for sale must be from 1% to 90%"));
  assert.equal(await read(Processor, "nextId"), circuits, "nothing was sent for bad auction settings");
  await page.getByLabel(/Share of supply/).fill("30");
  // the terms to be signed give the reserve the way it was typed: per token
  await appears(page.getByText(/You will sign: .*Reserve 0\.0₅1 OKB per token/));
  await page.screenshot({ path: `${SHOTS}/new-auction.png`, fullPage: true });
  const auction = await launched(count + 1n);
  assert.equal(auction.circuitId, circuits + 1n, "the upload was taped out");
  assert.notEqual(BigInt(auction.auction), 0n, "auction created");

  await page.getByRole("link", { name: /Open launch/ }).click();
  await appears(page.getByText("Bidding is open"));
  assert.deepEqual(problems, []);
  console.log("new e2e ok", SHOTS);
} finally {
  await stop();
}
