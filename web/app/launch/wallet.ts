import { createWalletClient, custom, defineChain, type Abi, type Address, type EIP1193Provider } from "viem";
import { client } from "../chain";
import { CHAIN_ID } from "../deployments";
import { toast } from "sonner";

const EXPLORER_TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

const chain = defineChain({
  id: CHAIN_ID,
  name: "X Layer testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://testrpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKX Explorer", url: "https://web3.okx.com/explorer/x-layer-testnet" } },
});

export const provider = () => (window as unknown as { ethereum?: EIP1193Provider }).ethereum;

// what a toast calls each transaction
const LABELS: Record<string, string> = {
  approve: "Approve", swap: "Trade", tapeout: "Tape out the rule", launch: "Create token", launchWithAuction: "Create token",
  post: "Post bond", reach: "Step to rule state", commit: "Commit", refute: "Refute", set: "Save token details",
};

/** The connected wallet, on testnet (added to the wallet if it does not know it). Its writes show toasts. */
export async function connect() {
  const eth = provider();
  if (!eth) throw new Error("No wallet found in this browser.");
  const anyWallet = createWalletClient({ chain, transport: custom(eth) });
  const [account] = await anyWallet.requestAddresses();
  if ((await anyWallet.getChainId()) !== CHAIN_ID) {
    // 4902: the wallet has never heard of this chain
    await anyWallet.switchChain({ id: CHAIN_ID }).catch(async (e) => {
      if (!/4902|unrecognized|not been added/i.test(`${e.code} ${e.message}`)) throw e;
      await anyWallet.addChain({ chain });
      await anyWallet.switchChain({ id: CHAIN_ID });
    });
  }
  const wallet = createWalletClient({ account, chain, transport: custom(eth) });
  const write = wallet.writeContract;
  const writeContract = (async (args: Parameters<typeof write>[0]) => {
    const label = LABELS[args.functionName] ?? args.functionName;
    const id = toast.loading(`${label}: confirm in your wallet`);
    const link = (hash: string) => ({ label: "Explorer", onClick: () => window.open(EXPLORER_TX + hash, "_blank", "noopener") });
    try {
      const hash = await write(args);
      toast.loading(`${label}: pending`, { id, action: link(hash) });
      client.waitForTransactionReceipt({ hash }).then(
        (r) => (r.status === "success" ? toast.success : toast.error)(`${label}: ${r.status === "success" ? "confirmed" : "failed"}`, { id, action: link(hash), duration: 8000 }),
        () => toast.error(`${label}: no answer from the node`, { id, action: link(hash) }),
      );
      return hash;
    } catch (e) {
      toast.error(`${label}: ${(e as Error).message.split("\n")[0]}`, { id, duration: 8000 });
      throw e;
    }
  }) as typeof write;
  return { ...wallet, writeContract };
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

// a node that never answers must end in a message, not in "Reading…" for ever
export const within = <T>(read: Promise<T>, ms = 30_000): Promise<T> =>
  Promise.race([read, new Promise<never>((_, fail) => setTimeout(() => fail(new Error("the testnet node did not answer; reload to retry")), ms))]);

// gas passed to the wallet, so it does not estimate again on a node that is behind
export const margin = (gas: bigint) => (gas * BigInt(12)) / BigInt(10);

type Call = { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; value?: bigint };

/** Estimate (waiting for a node that is behind), send, and wait for a successful receipt. */
export async function send(wallet: Awaited<ReturnType<typeof connect>>, call: Call) {
  const gas = await retry(() => client.estimateContractGas({ ...call, account: wallet.account.address }), 5);
  const hash = await wallet.writeContract({ ...call, gas: margin(gas) });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${call.functionName} failed: ${hash}`);
  return receipt;
}
