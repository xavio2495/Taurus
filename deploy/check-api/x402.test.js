// Against a local anvil with the payment token (needs Foundry and `forge build` in contracts/).
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPublicClient, createTestClient, createWalletClient, defineChain, http, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createCheckServer } from "./x402.js";
import { payCheck } from "../../circuits/agent/pay-check.js";

const artifact = JSON.parse(readFileSync(new URL("../../contracts/out/PaymentToken.sol/PaymentToken.json", import.meta.url)));
const chain = defineChain({ id: 1952, name: "local", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: ["http://127.0.0.1:8553"] } } });

test("402, pay, 200; replay and underpayment refused; no charge without a result", { timeout: 120_000 }, async () => {
  const anvil = spawn("anvil", ["--port", "8553", "--chain-id", "1952", "--silent"], { stdio: "ignore" });
  let server;
  try {
    const client = createPublicClient({ chain, transport: http(), pollingInterval: 100 });
    for (let i = 0; ; i++) {
      try { await client.getChainId(); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); }
    }
    const facilitator = privateKeyToAccount(generatePrivateKey()), payer = privateKeyToAccount(generatePrivateKey());
    await createTestClient({ chain, mode: "anvil", transport: http() }).setBalance({ address: facilitator.address, value: 10n ** 18n });
    const wallet = createWalletClient({ account: facilitator, chain, transport: http() });
    const deployed = await client.waitForTransactionReceipt({ hash: await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode.object }) });
    const token = deployed.contractAddress;
    const abi = parseAbi(["function mint(address,uint256)", "function balanceOf(address) view returns (uint256)"]);
    await client.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: token, abi, functionName: "mint", args: [payer.address, 25000n] }) });

    let checks = 0;
    const check = async (id) => (checks++, id === "7" ? { checked: false, reasons: ["node down"] } : { checked: true, verdict: "ok", launchId: id });
    const payTo = "0x000000000000000000000000000000000000cafe";
    server = createCheckServer({ check, client, wallet, token, tokenName: "Test USDT0", payTo, price: 10000n, chainId: 1952 });
    await new Promise((done) => server.listen(0, done));
    const url = (id) => `http://127.0.0.1:${server.address().port}/check/${id}`;
    const balance = () => client.readContract({ address: token, abi, functionName: "balanceOf", args: [payTo] });

    const unpaid = await fetch(url(0));
    assert.equal(unpaid.status, 402);
    const offer = JSON.parse(Buffer.from(unpaid.headers.get("PAYMENT-REQUIRED"), "base64"));
    assert.deepEqual([offer.x402Version, offer.accepts[0].amount, offer.accepts[0].network], [2, "10000", "eip155:1952"]);
    assert.equal(checks, 0);

    const paid = await payCheck(url(0), { account: payer, token });
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.deepEqual([paid.body.verdict, paid.receipt.success, paid.receipt.payer], ["ok", true, payer.address]);
    assert.equal(await balance(), 10000n);

    const replay = await fetch(url(0), { headers: { "PAYMENT-SIGNATURE": paid.payment } });
    assert.equal(replay.status, 402);
    assert.equal((await replay.json()).error, "authorization already used");
    assert.equal(await balance(), 10000n);

    // an agent that signs for less than the price is asked again, and nothing moves
    const cheap = (u, o) => (o ? fetch(u, o) : fetch(u).then((r) => {
      const required = JSON.parse(Buffer.from(r.headers.get("PAYMENT-REQUIRED"), "base64"));
      required.accepts[0].amount = "9999";
      return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": Buffer.from(JSON.stringify(required)).toString("base64") } });
    }));
    const under = await payCheck(url(0), { account: payer, token, fetcher: cheap });
    assert.deepEqual([under.status, under.body.error], [402, "invalid_exact_evm_payload_authorization_value"]);

    // a forged signature, an empty wallet, junk
    const forged = JSON.parse(Buffer.from(paid.payment, "base64"));
    forged.payload.authorization.nonce = "0x" + "1".repeat(64);
    const bad = await fetch(url(0), { headers: { "PAYMENT-SIGNATURE": Buffer.from(JSON.stringify(forged)).toString("base64") } });
    assert.equal((await bad.json()).error, "invalid_exact_evm_payload_signature");
    const broke = await payCheck(url(0), { account: privateKeyToAccount(generatePrivateKey()), token });
    assert.equal(broke.body.error, "insufficient_funds");
    assert.equal((await fetch(url(0), { headers: { "PAYMENT-SIGNATURE": "!!" } })).status, 400);

    // HEAD names the price and takes nothing, even with a good payment attached
    const head = await fetch(url(0), { method: "HEAD", headers: { "PAYMENT-SIGNATURE": paid.payment } });
    assert.equal(head.status, 402);
    assert.ok(head.headers.get("PAYMENT-REQUIRED"));
    assert.equal(await balance(), 10000n);

    // no result, no charge
    const none = await payCheck(url(7), { account: payer, token });
    assert.equal(none.status, 503);
    assert.equal(await balance(), 10000n);

    // the client's own limits
    await assert.rejects(payCheck(url(0), { account: payer, token, maxAmount: 9999n }), /not paying/);
    await assert.rejects(payCheck(url(0), { account: payer, token: "0x" + "1".repeat(40) }), /not paying/);
  } finally {
    server?.close();
    anvil.kill();
  }
});
