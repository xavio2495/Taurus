"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { formatEther, type Address, type EIP1193Provider } from "viem";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { client } from "../chain";
import { EXPLORER } from "../deployments";
import { connect, provider } from "../launch/wallet";

const FAUCET = "https://web3.okx.com/xlayer/faucet";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function WalletButton() {
  const [account, setAccount] = useState<Address>();
  const [balance, setBalance] = useState<bigint>();

  // show a wallet the site was already allowed to see, without asking
  useEffect(() => {
    const eth = provider() as (EIP1193Provider & { on?: EIP1193Provider["on"] }) | undefined;
    if (!eth) return;
    const take = (list: readonly Address[]) => setAccount(list[0]);
    eth.request({ method: "eth_accounts" }).then(take, () => {});
    eth.on?.("accountsChanged", take);
    return () => eth.removeListener?.("accountsChanged", take);
  }, []);

  const read = useCallback(() => {
    if (account) client.getBalance({ address: account }).then(setBalance, () => setBalance(undefined));
  }, [account]);
  useEffect(() => {
    const first = setTimeout(read);
    const timer = setInterval(read, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [read]);

  const okb = balance === undefined ? "…" : `${(+formatEther(balance)).toFixed(4)} OKB`;

  if (!account)
    return (
      <Button
        size="lg"
        variant="outline"
        onClick={() =>
          connect().then(
            (w) => setAccount(w.account.address),
            (e: Error) => toast.error(e.message.split("\n")[0]),
          )
        }
      >
        <span>
          Connect<span className="max-sm:sr-only"> wallet</span>
        </span>
      </Button>
    );

  return (
    <Dialog onOpenChange={(open) => open && read()}>
      <DialogTrigger render={<Button size="lg" variant="outline" className="tabular-nums" />}>
        <span className="max-sm:hidden">{okb}</span> {short(account)}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Your wallet</DialogTitle>
          <DialogDescription className="break-all">{account}</DialogDescription>
        </DialogHeader>
        <p className="text-2xl font-bold tabular-nums">{okb}</p>
        <p className="text-muted-foreground">Testnet OKB has no value.</p>
        <div className="flex flex-wrap gap-2">
          <a className={buttonVariants({ size: "lg" })} href={FAUCET} target="_blank" rel="noopener noreferrer">Get testnet OKB</a>
          <a className={buttonVariants({ size: "lg", variant: "outline" })} href={EXPLORER + account} target="_blank" rel="noopener noreferrer">Explorer</a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
