#!/usr/bin/env node
// An agent buying one check: ask, read the price, sign a transfer, ask again. Needs viem.
// usage: PAYER_KEY=… node agent/pay-check.js <api url> <launch id>      exit code 0 = verdict ok, 1 = anything else
// It pays only the pinned test token, on testnet, and never more than MAX_AMOUNT units (default 10000 = 0.01).
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const packed = new URL("./x402.json", import.meta.url);
const record = JSON.parse(readFileSync(existsSync(packed) ? packed : new URL("../../contracts/deployments/1952-x402.json", import.meta.url)));
const NETWORK = "eip155:1952";

export async function payCheck(url, { account, maxAmount = 10000n, token = record.PaymentToken, fetcher = fetch }) {
  const first = await fetcher(url);
  if (first.status !== 402) return { status: first.status, body: await first.json() };
  const required = JSON.parse(Buffer.from(first.headers.get("PAYMENT-REQUIRED") ?? "", "base64").toString("utf8"));
  const offer = required.accepts?.find((o) => o.scheme === "exact" && o.network === NETWORK && o.asset?.toLowerCase() === token.toLowerCase());
  if (!offer) throw new Error("the server does not ask for the known test token on testnet; not paying");
  if (BigInt(offer.amount) > maxAmount) throw new Error(`the server asks ${offer.amount} units, more than the ${maxAmount} allowed; not paying`);

  const now = Math.floor(Date.now() / 1000);
  const authorization = {
    from: account.address, to: offer.payTo, value: offer.amount, validAfter: String(now - 60),
    validBefore: String(now + Math.min(Number(offer.maxTimeoutSeconds) || 60, 300)), nonce: "0x" + randomBytes(32).toString("hex"),
  };
  const signature = await account.signTypedData({
    domain: { name: offer.extra.name, version: offer.extra.version, chainId: 1952, verifyingContract: offer.asset },
    types: { TransferWithAuthorization: [
      { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
    primaryType: "TransferWithAuthorization",
    message: { ...authorization, value: BigInt(authorization.value), validAfter: BigInt(authorization.validAfter), validBefore: BigInt(authorization.validBefore) },
  });
  const payment = Buffer.from(JSON.stringify({ x402Version: 2, resource: required.resource, accepted: offer, payload: { signature, authorization } })).toString("base64");
  const paid = await fetcher(url, { headers: { "PAYMENT-SIGNATURE": payment } });
  const receipt = paid.headers.get("PAYMENT-RESPONSE");
  return { status: paid.status, body: await paid.json(), payment, receipt: receipt && JSON.parse(Buffer.from(receipt, "base64").toString("utf8")) };
}

if (globalThis.process?.argv[1]?.match(/pay-check\.js$|taurus-pay-check$/)) {
  const [api, launchId] = process.argv.slice(2);
  if (!api || !launchId || !process.env.PAYER_KEY) throw new Error("usage: PAYER_KEY=… node pay-check.js <api url> <launch id>");
  const { privateKeyToAccount } = await import("viem/accounts");
  const account = privateKeyToAccount(process.env.PAYER_KEY);
  const result = await payCheck(`${api.replace(/\/$/, "")}/check/${launchId}`, { account, maxAmount: BigInt(process.env.MAX_AMOUNT ?? 10000) });
  console.log(JSON.stringify({ status: result.status, receipt: result.receipt, ...result.body }, null, 2));
  process.exitCode = result.status === 200 && result.body.verdict === "ok" ? 0 : 1;
}
