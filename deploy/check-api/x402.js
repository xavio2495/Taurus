// GET /check/:launchId, paid with x402 v2, "exact" scheme (EIP-3009). The server is its own facilitator: it
// verifies the signed transfer, makes sure there is a result to sell, submits the transfer, then answers.
import { createServer } from "node:http";
import { parseAbi, parseSignature, recoverTypedDataAddress, getAddress, isAddress, isHex } from "viem";

export const tokenAbi = parseAbi([
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function authorizationState(address, bytes32) view returns (bool)",
  "function balanceOf(address) view returns (uint256)",
  "function name() view returns (string)",
]);

export const AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
};

const MAX_HEADER = 4096;
const SETTLE_MARGIN = 10n; // seconds a payment must still be valid for when it arrives
const encode = (o) => Buffer.from(JSON.stringify(o)).toString("base64");
const uint = (v) => typeof v === "string" && /^\d{1,78}$/.test(v);

class Refused extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
  }
}

export function createCheckServer({ check, client, wallet, token, tokenName, payTo, price, chainId, publicUrl }) {
  const network = `eip155:${chainId}`;
  const requirements = {
    scheme: "exact", network, amount: String(price), asset: token, payTo, maxTimeoutSeconds: 120,
    extra: { assetTransferMethod: "eip3009", name: tokenName, version: "1" },
  };
  const busy = new Set(); // authorizations being handled right now
  const spent = new Set(); // settled here: a lagging node may still call them unused. The chain is the record.
  const pending = new Map(); // submitted but unconfirmed: the same payment may collect its result once
  let queue = Promise.resolve(); // one transaction at a time, so the facilitator's nonces do not collide

  async function verify(header) {
    if (header.length > MAX_HEADER) throw new Refused(400, "payment header too large");
    let sent;
    try {
      sent = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    } catch {
      throw new Refused(400, "payment header is not base64 JSON");
    }
    const a = sent?.payload?.authorization, signature = sent?.payload?.signature;
    if (sent?.x402Version !== 2 || !a || !isHex(signature) || signature.length !== 132 || !isAddress(a.from ?? "") || !isAddress(a.to ?? "") ||
      !uint(a.value) || !uint(a.validAfter) || !uint(a.validBefore) || !isHex(a.nonce) || a.nonce.length !== 66) {
      throw new Refused(400, "malformed payment payload");
    }
    const asked = sent.accepted ?? {};
    if (asked.scheme !== "exact" || asked.network !== network || String(asked.asset).toLowerCase() !== token.toLowerCase()) {
      throw new Refused(402, "invalid_payment_requirements");
    }
    if (a.to.toLowerCase() !== payTo.toLowerCase()) throw new Refused(402, "invalid_exact_evm_payload_recipient_mismatch");
    if (BigInt(a.value) !== BigInt(price)) throw new Refused(402, "invalid_exact_evm_payload_authorization_value");
    const now = BigInt(Math.floor(Date.now() / 1000));
    if (BigInt(a.validAfter) >= now) throw new Refused(402, "invalid_exact_evm_payload_authorization_valid_after");
    if (BigInt(a.validBefore) <= now + SETTLE_MARGIN) throw new Refused(402, "invalid_exact_evm_payload_authorization_valid_before");
    const message = {
      from: getAddress(a.from), to: getAddress(a.to), value: BigInt(a.value), validAfter: BigInt(a.validAfter),
      validBefore: BigInt(a.validBefore), nonce: a.nonce,
    };
    const signer = await recoverTypedDataAddress({
      domain: { name: tokenName, version: "1", chainId, verifyingContract: token },
      types: AUTHORIZATION_TYPES, primaryType: "TransferWithAuthorization", message, signature,
    }).catch(() => null);
    if (signer !== message.from) throw new Refused(402, "invalid_exact_evm_payload_signature");
    return { ...message, signature, key: `${message.from}:${a.nonce}`.toLowerCase() };
  }

  async function settle(p) {
    const { r, s, yParity } = parseSignature(p.signature);
    const call = {
      address: token, abi: tokenAbi, functionName: "transferWithAuthorization",
      args: [p.from, p.to, p.value, p.validAfter, p.validBefore, p.nonce, 27 + yParity, r, s],
    };
    const turn = queue.then(async () => {
      await client.simulateContract({ ...call, account: wallet.account });
      return wallet.writeContract(call);
    });
    queue = turn.catch(() => {});
    return turn;
  }

  async function handle(req) {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/health") return { status: 200, body: { ok: true } };
    const match = (req.method === "GET" || req.method === "HEAD") && url.pathname.match(/^\/check\/(\d{1,12})$/);
    if (!match) return { status: 404, body: { error: "GET /check/<launch id>" } };
    const resource = { url: `${publicUrl ?? `http://${req.headers.host}`}${url.pathname}`, description: "Check of a Taurus launch's trading rule", mimeType: "application/json" };
    const required = (error, extra = {}) => ({
      status: 402, body: { error }, headers: { "PAYMENT-REQUIRED": encode({ x402Version: 2, error, resource, accepts: [requirements] }), ...extra },
    });
    // HEAD only asks the price: it has no body to deliver, so it must never take a payment
    const header = req.method === "HEAD" ? undefined : req.headers["payment-signature"];
    if (!header) return required("PAYMENT-SIGNATURE header is required");

    let p;
    try {
      p = await verify(String(header));
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      return e.status === 402 ? required(e.message) : { status: e.status, body: { error: e.message } };
    }
    if (busy.has(p.key)) return required("payment already being processed");
    busy.add(p.key);
    try {
      let hash = pending.get(p.key);
      if (!hash) {
        const [used, balance] = await Promise.all([
          client.readContract({ address: token, abi: tokenAbi, functionName: "authorizationState", args: [p.from, p.nonce] }),
          client.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [p.from] }),
        ]);
        if (used || spent.has(p.key)) return required("authorization already used");
        if (balance < p.value) return required("insufficient_funds");
      }
      // nothing is charged for a launch that could not be checked
      const result = await check(match[1]);
      if (!result.checked) return { status: 503, body: { error: "could not check this launch; you were not charged", reasons: result.reasons } };
      const settlement = (success, extra) => ({ "PAYMENT-RESPONSE": encode({ success, transaction: hash ?? "", network, payer: p.from, ...extra }) });
      try {
        hash ??= await settle(p);
      } catch (e) {
        console.error("settle failed:", e.shortMessage ?? e.message);
        return required("settlement failed", settlement(false, { errorReason: "unexpected_settle_error" }));
      }
      const receipt = await client.waitForTransactionReceipt({ hash, timeout: 60_000 }).catch(() => null);
      if (!receipt) {
        pending.set(p.key, hash);
        return required("settlement_pending: send the same payment again", settlement(false, { errorReason: "settlement_pending" }));
      }
      pending.delete(p.key);
      if (receipt.status !== "success") return required("settlement failed", settlement(false, { errorReason: "invalid_transaction_state" }));
      spent.add(p.key);
      return { status: 200, body: result, headers: settlement(true) };
    } finally {
      busy.delete(p.key);
    }
  }

  return createServer((req, res) => {
    handle(req).catch((e) => {
      console.error(e);
      return { status: 500, body: { error: "internal error" } };
    }).then(({ status, body, headers = {} }) => {
      res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-expose-headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE", ...headers });
      res.end(JSON.stringify(body));
    });
  });
}
