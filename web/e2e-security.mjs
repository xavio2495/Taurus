// Hostile token strings and picture, and a price that moves between the quote and the signature, on a local
// fork. Setup as in e2e-fork.mjs, then: node e2e-security.mjs
import assert from "node:assert/strict";
import { parseAbi, parseEther, parseEventLogs } from "viem";
import { SHOTS, as, client, deployments, start } from "./e2e-fork.mjs";
import { priceLimit } from "./app/launch/swap.ts";

const { LaunchFactory, RuleHook, TokenMetadata } = deployments("1952-launch");
const { PoolSwapTest, rulePresets } = deployments("1952");
const ZERO = "0x0000000000000000000000000000000000000000";
const abi = parseAbi([
  "function launch(string name, string symbol, uint256 supply, uint256 circuitId, address quote, int24 startTick) returns (uint256, address)",
  "event Launched(uint256 indexed id, address indexed token, address indexed launcher, address auction, uint256 circuitId, bytes32 netlistHash)",
  "function set(uint256 launchId, string description, bytes image, string website, string x)",
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }",
  "struct TestSettings { bool takeClaims; bool settleUsingBurn; }",
  "function swap(PoolKey key, SwapParams params, TestSettings settings, bytes hookData) payable returns (int256)",
  "function balanceOf(address) view returns (uint256)",
]);
const mined = async (hash) => {
  await client.mine({ blocks: 1 });
  return client.waitForTransactionReceipt({ hash });
};

const creator = await as("0x000000000000000000000000000000000000bad1");
const flat = BigInt(rulePresets.find((p) => p.key === "flat1").circuitId);
const hostile = `‮Evil ${"very ".repeat(40)}✓ All lines proved`;
const launched = await mined(await client.writeContract({
  account: creator, address: LaunchFactory, abi, functionName: "launch", args: [hostile, "O​KB", 10n ** 27n, flat, ZERO, 138180],
}));
const [{ args: { id, token } }] = parseEventLogs({ abi, eventName: "Launched", logs: launched.logs });
// a WebP header that declares 16000 x 16000
const u24 = (n) => [n & 255, (n >> 8) & 255, n >> 16];
const bomb = "0x" + Buffer.from([...Buffer.from("RIFF"), 22, 0, 0, 0, ...Buffer.from("WEBPVP8X"), 10, 0, 0, 0, 0, 0, 0, 0, ...u24(15999), ...u24(15999)]).toString("hex");
await mined(await client.writeContract({ account: creator, address: TokenMetadata, abi, functionName: "set", args: [id, "hello‮", bomb, "", ""] }));

const me = "0x00000000000000000000000000000000000b0b0b";
const whale = await as("0x000000000000000000000000000000000000feed");
await client.setBalance({ address: whale, value: parseEther("1000") });
const { page, problems, url, appears, stop } = await start(me);
try {
  await page.goto(`${url}/token?id=${id}`);
  await appears(page.getByText("This token calls itself OKB. It is not that currency."));
  const body = await page.locator("body").innerText();
  assert.ok(!/[‮​]/.test(body), "no bidi or zero-width characters on the page");
  const heading = await page.locator("h1").innerText();
  assert.ok(heading.length <= 40 + 1 + 11 && !heading.includes("All lines proved"), `name capped: ${heading}`);
  await appears(page.getByText("Made by", { exact: false }).or(page.getByText("hello")));
  assert.equal(await page.locator("header img[src^='blob:']").count() + await page.locator("main img[src^='blob:']").count(), 0, "oversized picture not drawn");

  await page.goto(`${url}/trade?id=${id}`);
  await appears(page.getByRole("form", { name: "Order" }), 90_000);
  // partial fill is said before signing
  const amount = page.getByLabel(/^Amount \(/);
  await amount.fill("500");
  await client.setBalance({ address: me, value: parseEther("1000") });
  await page.getByRole("button", { name: "Get quote" }).click();
  await appears(page.getByText(/Partial fill: only/));

  // quote, then someone moves the price past 5% before the confirmation
  await amount.fill("0.001");
  await page.getByRole("button", { name: "Get quote" }).click();
  await appears(page.getByRole("region", { name: "Quote" }));
  await appears(page.getByRole("form", { name: "Order" }).getByText(/\(this token\)/)); // what you get is not passed off as the currency
  const key = { currency0: ZERO, currency1: token, fee: 0, tickSpacing: 60, hooks: RuleHook };
  await mined(await client.writeContract({
    account: whale, address: PoolSwapTest, abi, functionName: "swap", value: parseEther("100"),
    args: [key, { zeroForOne: true, amountSpecified: -parseEther("100"), sqrtPriceLimitX96: priceLimit(1000n * 2n ** 96n, true, 0.5) }, { takeClaims: false, settleUsingBurn: false }, "0x"],
  }));
  const held = () => client.readContract({ address: token, abi, functionName: "balanceOf", args: [me] });
  await page.getByRole("button", { name: "Confirm buy" }).click();
  await appears(page.getByText("The price moved more than 5% since the figure you saw"));
  assert.equal(await held(), 0n, "nothing was bought");
  await page.screenshot({ path: `${SHOTS}/moved.png`, fullPage: true });
  await page.getByRole("button", { name: "Confirm buy" }).click();
  await appears(page.getByRole("status").filter({ hasText: /^Done:/ }), 90_000);
  assert.ok((await held()) > 0n, "the second confirmation, on the new figure, buys");
  assert.deepEqual(problems, []);
  console.log("security e2e ok", SHOTS);
} finally {
  await stop();
}
