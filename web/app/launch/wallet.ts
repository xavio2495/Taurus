import { createWalletClient, custom, defineChain, type Abi, type Address, type EIP1193Provider } from "viem";
import { client } from "../chain";
import { CHAIN_ID } from "../deployments";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const EXPLORER_TX = "https://web3.okx.com/explorer/x-layer-testnet/tx/";

const chain = defineChain({
  id: CHAIN_ID,
  name: "X Layer testnet",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://testrpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKX Explorer", url: "https://web3.okx.com/explorer/x-layer-testnet" } },
});

export const OKX = "com.okex.wallet";
export type Choice = { id: string; name: string; icon?: string; preferred: boolean; provider: EIP1193Provider };
type Announced = { info: { name?: unknown; icon?: unknown; rdns?: unknown; uuid?: unknown }; provider: EIP1193Provider };
type Injected = { ethereum?: EIP1193Provider; okxwallet?: EIP1193Provider };

const announced = new Map<string, Choice>();
const STORED = "taurus:wallet";

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event) => {
    const { info, provider: found } = (event as CustomEvent<Announced>).detail ?? {};
    if (!found || typeof info?.rdns !== "string") return;
    // the name and icon are whatever the extension says: shown, never trusted
    const icon = typeof info.icon === "string" && /^(data:image\/|https:\/\/)/.test(info.icon) ? info.icon : undefined;
    const name = typeof info.name === "string" ? Array.from(info.name.replace(/[\p{Cc}\p{Cf}]/gu, "")).slice(0, 32).join("") : "";
    announced.set(info.rdns, { id: info.rdns, name: name || "Wallet", icon, preferred: info.rdns === OKX, provider: found });
  });
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

/** The wallets in this browser: OKX first. `window.ethereum` counts only when nothing announces itself. */
export function choices(): Choice[] {
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const { ethereum, okxwallet } = window as unknown as Injected;
  const list = [...announced.values()];
  if (okxwallet && !announced.has(OKX)) list.push({ id: OKX, name: "OKX Wallet", preferred: true, provider: okxwallet });
  if (!list.length && ethereum) list.push({ id: "injected", name: "Browser wallet", preferred: false, provider: ethereum });
  return list.sort((a, b) => Number(b.preferred) - Number(a.preferred));
}

/** The chosen wallet, if one was chosen (or there is nothing to choose between and nothing announced). */
export function provider(): EIP1193Provider | undefined {
  if (typeof window === "undefined") return undefined;
  const found = choices();
  const stored = localStorage.getItem(STORED);
  return found.find((c) => c.id === stored)?.provider ?? (found.length === 1 && found[0].id === "injected" ? found[0].provider : undefined);
}

// the picker, drawn by <WalletPicker/>, asked for from anywhere
type Pick = { choices: Choice[]; done: (c: Choice | null) => void };
let asking: Pick | null = null;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((w) => w());
export const watchWallet = (watcher: () => void) => {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};
export const pickRequest = () => asking;

function pick(): Promise<Choice | null> {
  return new Promise((resolve) => {
    asking?.done(null);
    asking = {
      choices: choices(),
      done: (c) => {
        asking = null;
        if (c) localStorage.setItem(STORED, c.id);
        changed();
        resolve(c);
      },
    };
    changed();
  });
}

/** Whether the chosen wallet is on this chain; undefined until it has answered. */
export function useOnChain(): boolean | undefined {
  const [on, setOn] = useState<boolean>();
  const account = useAccount();
  useEffect(() => {
    const eth = provider() as (EIP1193Provider & { on?: EIP1193Provider["on"] }) | undefined;
    if (!account || !eth) return;
    const take = (id: string) => setOn(Number(id) === CHAIN_ID);
    const read = () => eth.request({ method: "eth_chainId" }).then(take, () => setOn(false));
    read();
    const unwatch = watchWallet(read);
    eth.on?.("chainChanged", take);
    return () => {
      unwatch();
      eth.removeListener?.("chainChanged", take);
    };
  }, [account]);
  return account ? on : undefined;
}

/** Forget the chosen wallet, so the next action asks again. */
export function forgetWallet() {
  localStorage.removeItem(STORED);
  changed();
}

/** The connected address, kept current. Never asks the wallet for permission. */
export function useAccount(): Address | undefined {
  const [account, setAccount] = useState<Address>();
  useEffect(() => {
    let stop = () => {};
    const attach = () => {
      stop();
      const eth = provider() as (EIP1193Provider & { on?: EIP1193Provider["on"] }) | undefined;
      if (!eth) return setAccount(undefined);
      const take = (list: readonly Address[]) => setAccount(list[0]);
      eth.request({ method: "eth_accounts" }).then(take, () => {});
      eth.on?.("accountsChanged", take);
      stop = () => eth.removeListener?.("accountsChanged", take);
    };
    // wallets announce a moment after the page starts
    const timer = setTimeout(attach, 100);
    const unwatch = watchWallet(attach);
    return () => {
      clearTimeout(timer);
      unwatch();
      stop();
    };
  }, []);
  return account;
}

// what a toast calls each transaction
const LABELS: Record<string, string> = {
  approve: "Approve", swap: "Trade", tapeout: "Tape out the rule", launch: "Create token", launchWithAuction: "Create token",
  post: "Post bond", reach: "Step to rule state", commit: "Commit", refute: "Refute", set: "Save token details",
};

/** The connected wallet, on testnet (added to the wallet if it does not know it). Its writes show toasts. */
export async function connect() {
  // a wallet already chosen is used; otherwise the picker asks, and says what to install if there is none
  const eth = provider() ?? (await pick())?.provider;
  if (!eth) throw new Error("No wallet connected.");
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
  changed(); // the account and the chain are both settled now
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
