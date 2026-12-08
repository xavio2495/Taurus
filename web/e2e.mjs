// A real buy and sell on the deployed site, in a headless browser whose wallet is a testnet key.
//   flock ~/.cache/taurus-keys/keyA.lock node --dns-result-order=ipv4first e2e.mjs
//   … node e2e.mjs refute     instead: the launcher bonds a false claim on the trap and the same wallet refutes it
//   … node e2e.mjs launch     instead: launch a pool of the example rule from /new, with a 0.001 OKB bond
// The key stays in this process: the page only gets a window.ethereum that forwards to it.
// Env: SITE, RPC, KEY_FILE (KEY=…), CHROMIUM (browser binary), SHOTS (screenshot folder), SPEND (OKB).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, parseEther } from "viem";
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

async function tradeRun(page, open) {
  await open(1);
  await page.getByText(/\d+ warnings? to read before you trade/).waitFor();
  await page.screenshot({ path: `${SHOTS}/trap.png`, fullPage: true });
  console.log("trap:", await page.getByText(/\d+ warnings? to read before you trade/).textContent());

  // a named demo token under the standard rule (Aurora Drift unless TOKEN says otherwise)
  await open(Number(process.env.TOKEN ?? 12));
  assert.equal(await page.getByText(/\d+ warnings? to read/).count(), 0, "this rule shows no warning");
  await page.getByRole("button", { name: "Connect wallet" }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: /OKX Wallet/ }).click();
  await page.getByRole("button", { name: new RegExp(account.address.slice(-4), "i") }).first().waitFor();
  console.log("connected through the picker");
  const trade = async (side, amount) => {
    await page.getByRole("radio", { name: side }).check();
    // a number is typed; "50%" takes that share of the holding with the panel's own button
    if (amount.endsWith("%")) {
      await page.getByRole("button", { name: amount, exact: true }).click();
      await page.waitForFunction(() => [...document.querySelectorAll("form input")].some((i) => i.inputMode === "decimal" && Number(i.value) > 0));
    } else await page.getByLabel(/^Amount \(/).fill(amount);
    const before = sent.length;
    await page.getByRole("button", { name: "Get quote" }).click();
    await page.getByRole("button", { name: `Confirm ${side.toLowerCase()}` }).click({ timeout: 60_000 });
    const outcome = page.getByRole("status").filter({ hasText: "Done:" }).or(page.locator("form [role=alert]").last());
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
  await trade("Buy", SPEND);
  await trade("Sell", "50%");
  // both show under "Yours", linking to the transactions just sent
  await page.getByRole("tab", { name: "Yours" }).click();
  const mine = page.getByRole("tabpanel", { name: "Yours" });
  for (const hash of [sent[0], sent[sent.length - 1]]) await mine.locator(`a[href$="${hash}"]`).waitFor({ timeout: 120_000 });
  await page.screenshot({ path: `${SHOTS}/your-trades.png`, fullPage: true });
  console.log("both trades are listed under Yours");
  console.log("spent", formatEther(balance - (await client.getBalance({ address: account.address }))), "OKB net, including gas");
}

async function launchRun(page) {
  const start = await client.getBalance({ address: account.address });
  await page.goto(`${SITE}/new`);
  await page.getByText("All lines proved").waitFor({ timeout: 90_000 });
  await page.getByLabel("Name", { exact: true }).fill("Taurus Site");
  await page.getByLabel("Ticker", { exact: true }).fill("TSITE");
  await page.getByText("Advanced").click();
  await page.getByLabel(/never rises/).fill("0.001");
  await page.getByRole("button", { name: "Create token on testnet" }).click();
  const status = page.getByRole("status").filter({ hasText: /^Launched #/ });
  await status.waitFor({ timeout: 180_000 });
  console.log(await status.textContent());
  await page.screenshot({ path: `${SHOTS}/live-launched.png`, fullPage: true });
  for (const hash of sent) {
    const receipt = await client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success", hash);
    console.log(`  ${EXPLORER}${hash} gas ${receipt.gasUsed}`);
  }
  await page.getByRole("link", { name: /Open launch/ }).click();
  await page.getByRole("form", { name: "Order" }).waitFor({ timeout: 90_000 });
  console.log("launch page:", page.url());
  console.log("key A cost", formatEther(start - (await client.getBalance({ address: account.address }))), "OKB, of which 0.001 is the bond");
}

async function refuteRun(page, open) {
  const { LaunchBond } = JSON.parse(readFileSync(new URL("../contracts/deployments/1952-launch.json", import.meta.url)));
  const abi = parseAbi(["function post(uint256 launchId, uint8 kind, uint16 param, address currency, uint256 amount) payable returns (uint256)"]);
  const BURN = "0x000000000000000000000000000000000000dEaD";
  const amount = parseEther("0.0008");
  const link = async (label, hash) => {
    const receipt = await client.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success", hash);
    console.log(`${label} ${EXPLORER}${hash} gas ${receipt.gasUsed}`);
    return receipt;
  };
  const start = await client.getBalance({ address: account.address });
  // launch #1 is the trap; kind 2 = "the fee never rises"
  await link("post", await wallet.writeContract({
    address: LaunchBond, abi, functionName: "post",
    args: [1n, 2, 0, "0x0000000000000000000000000000000000000000", amount], value: amount,
  }));

  const button = page.getByRole("button", { name: "Refute" });
  for (let i = 0; i < 6 && !(await button.count()); i++) {
    await open(1);
    await button.waitFor({ timeout: 20_000 }).catch(() => {});
  }
  await page.screenshot({ path: `${SHOTS}/live-bond-open.png`, fullPage: true });
  const before = sent.length;
  await button.click();
  await page.getByText(/^Refuted\./).waitFor({ timeout: 180_000 });
  await page.screenshot({ path: `${SHOTS}/live-bond-refuted.png`, fullPage: true });
  let refutation;
  for (const hash of sent.slice(before)) refutation = await link("page", hash);
  // Refuted(..., burned) is the last word of the bond contract's only event in that transaction
  const log = refutation.logs.find((l) => l.address.toLowerCase() === LaunchBond.toLowerCase());
  const burned = BigInt("0x" + log.data.slice(-64));
  const at = refutation.blockNumber;
  // the node asked may be a block or two behind the one that gave the receipt
  const balanceAt = async (blockNumber, tries = 10) =>
    client.getBalance({ address: BURN, blockNumber }).catch(async (e) => {
      if (tries <= 1) throw e;
      await new Promise((done) => setTimeout(done, 2000));
      return balanceAt(blockNumber, tries - 1);
    });
  const [was, is] = await Promise.all([balanceAt(at - 1n), balanceAt(at)]);
  console.log(`bond ${formatEther(amount)} OKB, event says burned ${formatEther(burned)}, burn address gained ${formatEther(is - was)} in block ${at}`);
  assert.equal(burned, amount / 2n);
  assert.equal(is - was, amount / 2n);
  console.log("key A net cost", formatEther(start - (await client.getBalance({ address: account.address }))), "OKB");
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
  const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.exposeFunction("walletRequest", request);
  // the key's wallet announces itself the way an extension does (EIP-6963, under OKX's name) and, like one,
  // shows no account until asked once
  await page.addInitScript(() => {
    const provider = {
      request: async (args) => {
        if (args.method === "eth_requestAccounts") sessionStorage.setItem("allowed", "1");
        if (args.method === "eth_accounts" && !sessionStorage.getItem("allowed")) return [];
        return window.walletRequest(args);
      },
      on() {},
      removeListener() {},
    };
    const detail = { info: { rdns: "com.okex.wallet", name: "OKX Wallet", uuid: "test" }, provider };
    const say = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
    window.addEventListener("eip6963:requestProvider", say);
    say();
  });

  // #1 follows the trap rule
  const open = async (id) => {
    await page.goto(`${SITE}/trade?id=${id}`);
    await page.getByRole("form", { name: "Order" }).waitFor({ timeout: 90_000 });
  };

  if (process.argv[2] === "launch") await launchRun(page);
  else if (process.argv[2] === "refute") await refuteRun(page, open);
  else await tradeRun(page, open);
  assert.deepEqual(problems, []);
} finally {
  await browser.close();
}
