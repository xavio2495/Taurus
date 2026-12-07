import { createWalletClient, custom, defineChain, type EIP1193Provider } from "viem";
import { RPC } from "../chain";
import { CHAIN_ID } from "../deployments";

const chain = defineChain({
  id: CHAIN_ID,
  name: "Testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

export async function connect() {
  const eth = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
  if (!eth) throw new Error("No wallet found in this browser.");
  const anyWallet = createWalletClient({ chain, transport: custom(eth) });
  const [account] = await anyWallet.requestAddresses();
  if ((await anyWallet.getChainId()) !== CHAIN_ID) await anyWallet.switchChain({ id: CHAIN_ID });
  return createWalletClient({ account, chain, transport: custom(eth) });
}

// The public RPC's nodes can be a few seconds apart: right after a transaction one may not see it yet.
export async function retry<T>(read: () => Promise<T>, tries: number, final: (e: unknown) => boolean = () => false): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (tries <= 1 || final(e)) throw e;
    await new Promise((done) => setTimeout(done, 2000));
    return retry(read, tries - 1, final);
  }
}

// gas passed to the wallet, so it does not estimate again on a node that is behind
export const margin = (gas: bigint) => (gas * BigInt(12)) / BigInt(10);
