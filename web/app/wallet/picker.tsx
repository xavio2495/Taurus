"use client";

import { useSyncExternalStore } from "react";
import { Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pickRequest, watchWallet } from "../launch/wallet";

/** The one connect dialog, opened by whatever needs a wallet. */
export function WalletPicker() {
  const request = useSyncExternalStore(watchWallet, pickRequest, () => null);
  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && request?.done(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connect a wallet</DialogTitle>
          <DialogDescription>On X Layer testnet. Testnet coins have no value.</DialogDescription>
        </DialogHeader>
        {request && request.choices.length > 0 ? (
          <ul className="space-y-2">
            {request.choices.map((c) => (
              <li key={c.id}>
                <Button variant="secondary" className="h-12 w-full justify-start gap-3 text-sm" onClick={() => request.done(c)}>
                  {c.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element -- the wallet's own icon, data or https only
                    <img src={c.icon} alt="" className="size-6 rounded" referrerPolicy="no-referrer" />
                  ) : (
                    <Wallet aria-hidden="true" className="size-6" />
                  )}
                  <bdi>{c.name}</bdi>
                  {c.preferred && <Badge className="ml-auto">Preferred</Badge>}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-2">
            <p className="text-sm">No wallet found in this browser.</p>
            <a className={buttonVariants({ size: "lg", className: "w-full" })} href="https://web3.okx.com/download" target="_blank" rel="noopener noreferrer">
              Install OKX Wallet
            </a>
            <a className={buttonVariants({ size: "lg", variant: "secondary", className: "w-full" })} href="https://metamask.io/download" target="_blank" rel="noopener noreferrer">
              Install MetaMask
            </a>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
