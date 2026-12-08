// The connect step with two wallets announcing themselves (EIP-6963) and no chain: OKX is listed first, the
// create form stays shut until a wallet is connected on testnet, and opens after. Run: npm run build, node e2e-wallet.mjs
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { SHOTS, serve } from "./e2e-fork.mjs";

mkdirSync(SHOTS, { recursive: true });
const server = serve();
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  for (const [width, height, theme] of [[1440, 900, "light"], [2560, 1300, "light"], [1440, 900, "dark"], [2560, 1300, "dark"]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const problems = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.addInitScript((theme) => {
      localStorage.setItem("theme", theme);
      const announce = (rdns, name) => {
        let connected = false;
        let chain = "0x1";
        const provider = {
          request: async ({ method, params }) => {
            if (method === "eth_requestAccounts") connected = true;
            if (method === "eth_requestAccounts" || method === "eth_accounts") return connected ? ["0x00000000000000000000000000000000000ca11e"] : [];
            if (method === "wallet_switchEthereumChain") chain = params[0].chainId;
            if (method === "eth_chainId") return chain;
            return null;
          },
          on() {},
          removeListener() {},
        };
        const detail = Object.freeze({ info: { rdns, name, uuid: rdns, icon: "javascript:alert(1)" }, provider });
        const say = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
        window.addEventListener("eip6963:requestProvider", say);
        say();
      };
      // the other wallet announces first, so the order shown is the page's own
      announce("io.metamask", "Meta‮Mask");
      announce("com.okex.wallet", "OKX Wallet");
    }, theme);

    await page.goto(`${url}/new`);
    const open = page.getByRole("main").getByRole("button", { name: "Connect wallet" });
    await open.waitFor();
    assert.equal(await page.getByLabel("Ticker", { exact: true }).count(), 0, "no form before a wallet");
    await open.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const listed = await dialog.getByRole("listitem").allInnerTexts();
    assert.equal(listed.length, 2);
    assert.match(listed[0], /OKX Wallet\s*Preferred/);
    assert.equal(listed[1].trim(), "MetaMask", "direction controls are stripped from the name");
    assert.equal(await dialog.locator("img").count(), 0, "an icon that is not data or https is not drawn");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/dash-picker-${width}-${theme}.png` });
    await dialog.getByRole("button", { name: /OKX Wallet/ }).click();
    await page.getByLabel("Ticker", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("taurus:wallet")), "com.okex.wallet");
    assert.deepEqual(problems, []);
    await page.close();
  }
  console.log("wallet e2e ok");
} finally {
  await browser.close();
  server.close();
}
