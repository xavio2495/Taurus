// Env: FACILITATOR_KEY (pays the settlement gas; secret), PAY_TO (who is paid), PUBLIC_URL (optional),
// PRICE (token units, default 10000 = 0.01), RPC, PORT.
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { checkLaunch } from "../../circuits/agent/check-launch.js";
import { createCheckServer, tokenAbi } from "./x402.js";

const { FACILITATOR_KEY, PAY_TO, PUBLIC_URL, PRICE = "10000", RPC = "https://testrpc.xlayer.tech", PORT = "8080" } = process.env;
if (!FACILITATOR_KEY || !PAY_TO) throw new Error("set FACILITATOR_KEY and PAY_TO");
const { PaymentToken } = JSON.parse(readFileSync(new URL("../../contracts/deployments/1952-x402.json", import.meta.url)));

const chain = defineChain({ id: 1952, name: "X Layer testnet", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC) });
const account = privateKeyToAccount(`0x${FACILITATOR_KEY.trim().replace(/^0x/, "")}`);
if ((await client.getChainId()) !== chain.id) throw new Error("this service is for X Layer testnet only");
const token = getAddress(PaymentToken);

createCheckServer({
  check: (launchId) => checkLaunch({ launchId }),
  client, wallet: createWalletClient({ account, chain, transport: http(RPC) }),
  token, tokenName: await client.readContract({ address: token, abi: tokenAbi, functionName: "name" }),
  payTo: getAddress(PAY_TO), price: BigInt(PRICE), chainId: chain.id, publicUrl: PUBLIC_URL,
}).listen(Number(PORT), () => console.log(`check API on :${PORT}, ${PRICE} units of ${token} to ${PAY_TO}, gas from ${account.address}`));
