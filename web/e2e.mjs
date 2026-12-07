// A real buy and sell on the deployed site, in a headless browser whose wallet is a testnet key.
//   flock ~/.cache/taurus-keys/keyA.lock node --dns-result-order=ipv4first e2e.mjs
// The key stays in this process: the page only gets a window.ethereum that forwards to it.
// Env: SITE, RPC, KEY_FILE (KEY=…), CHROMIUM (browser binary), SHOTS (screenshot folder), SPEND (OKB).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { createPublicClient, createWalletClient, defineChain, formatEther, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const SITE = process.env.SITE ?? "https://taurus.xavio.dev";
const RPC = process.env.RPC ?? "https://testrpc.xlayer.tech";
const SHOTS = process.env.SHOTS ?? `${homedir()}/.cache/taurus-tmp/shots`;
const SPEND = process.env.SPEND ?? "0.0001";
const EXPLORER = "https://web3.okx.com/explorer/x-layer-testnet/tx/";
mkdirSync(SHOTS, { recursive: true });

const chain = defineChain({ id: 1952, name: "Testnet", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const keyFile = process.env.KEY_FILE ?? `${homedir()}/projects/celine/payee_private_key.env`;
const account = privateKeyToAccount(`0x${/^KEY=["']?(?:0x)?([0-9a-fA-F]{64})/m.exec(readFileSync(keyFile, "utf8"))[1]}`);
const client = createPublicClient({ chain, transport: http(RPC) });
const wallet = createWalletClient({ account, chain, transport: http(RPC) });
assert.equal(await client.getChainId(), 1952, "testnet only");

const sent = [];
async function request({ method, params = [] }) {
  if (method === "eth_requestAccounts" || method === "eth_accounts") return [account.address];
  if (method === "eth_sendTransaction") {
    const [{ to, data, value, gas }] = params;
    const hash = await wallet.sendTransaction({ to, data, value: value ? BigInt(value) : undefined, gas: gas ? BigInt(gas) : undefined });
    sent.push(hash);
    return hash;
  }
  return client.request({ method, params });
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.exposeFunction("walletRequest", request);
  await page.addInitScript(() => {
    window.ethereum = { request: (args) => window.walletRequest(args), on() {}, removeListener() {} };
  });

  const open = async (name) => {
    await page.goto(SITE);
    await page.getByRole("link", { name }).first().click();
    await page.getByRole("heading", { name: "Trade" }).waitFor({ timeout: 60_000 });
  };

  await open(/Taurus Trap/);
  await page.getByText(/This rule has \d+ warnings above/).waitFor();
  await page.screenshot({ path: `${SHOTS}/trap.png`, fullPage: true });
  console.log("trap:", await page.getByText(/This rule has \d+ warnings above/).textContent());

  await open(/Taurus Honest/);
  assert.equal(await page.getByText(/warnings above/).count(), 0, "honest rule shows no warning");
  const trade = async (side, amount) => {
    await page.getByRole("radio", { name: side }).check();
    await page.getByLabel(/Amount to spend/).fill(amount);
    const before = sent.length;
    await page.getByRole("button", { name: side }).click();
    const outcome = page.getByRole("status").filter({ hasText: "Done" }).or(page.locator("form [role=alert]").last());
    await outcome.filter({ hasText: /Done|refused|Error|error|fail|revert/ }).first().waitFor({ timeout: 120_000 });
    const text = await outcome.first().textContent();
    await page.screenshot({ path: `${SHOTS}/${side.toLowerCase()}.png`, fullPage: true });
    assert.match(text, /^Done/, text);
    console.log(`${side}: ${text}`);
    for (const hash of sent.slice(before)) {
      const receipt = await client.waitForTransactionReceipt({ hash });
      assert.equal(receipt.status, "success", hash);
      console.log(`  ${EXPLORER}${hash} gas ${receipt.gasUsed}`);
    }
    return text;
  };

  const balance = await client.getBalance({ address: account.address });
  const bought = /about ([\d.]+)/.exec(await trade("Buy", SPEND))[1];
  // sell half of what the buy returned; cut to 6 decimals so it parses at any precision
  await trade("Sell", (Number(bought) / 2).toFixed(6));
  console.log("spent", formatEther(balance - (await client.getBalance({ address: account.address }))), "OKB net, including gas");
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
}
