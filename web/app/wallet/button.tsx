"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { formatEther } from "viem";
import { Wallet } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { client } from "../chain";
import { EXPLORER } from "../deployments";
import { connect, forgetWallet, useAccount } from "../launch/wallet";

const FAUCET = "https://web3.okx.com/xlayer/faucet";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Connect, or the connected address with its balance. `card` is the sidebar's two-line form. */
export function WalletButton({ card = false }: { card?: boolean }) {
  const account = useAccount();
  const [balance, setBalance] = useState<bigint>();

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
  const size = card ? "h-12 w-full justify-start gap-2 rounded-lg px-2" : "";

  if (!account)
    return (
      <Button size="lg" variant={card ? "default" : "secondary"} className={size} onClick={() => connect().catch((e: Error) => toast.error(e.message.split("\n")[0]))}>
        <Wallet aria-hidden="true" />
        <span className={card ? "group-data-[collapsible=icon]:sr-only" : ""}>Connect<span className="max-sm:sr-only"> wallet</span></span>
      </Button>
    );

  return (
    <Dialog onOpenChange={(open) => open && read()}>
      <DialogTrigger render={<Button size="lg" variant="secondary" className={`tabular-nums ${size}`} />}>
        <Wallet aria-hidden="true" />
        {card ? (
          <span className="flex flex-col items-start leading-tight group-data-[collapsible=icon]:sr-only">
            <span>{short(account)}</span>
            <span className="text-muted-foreground">{okb}</span>
          </span>
        ) : (
          <>
            <span className="max-sm:hidden">{okb}</span> {short(account)}
          </>
        )}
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
          <a className={buttonVariants({ size: "lg", variant: "secondary" })} href={EXPLORER + account} target="_blank" rel="noopener noreferrer">Explorer</a>
          <Button size="lg" variant="ghost" onClick={() => { forgetWallet(); connect().catch(() => {}); }}>Change wallet</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
