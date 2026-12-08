"use client";

import { ConnectGate } from "@/components/blocks";
import { NewLaunch } from "./new";

// the form belongs to a wallet: its address is the launcher
export function Gated() {
  return <ConnectGate why="Connect a wallet to create a token. Its address becomes the launcher.">{(account) => <NewLaunch key={account} />}</ConnectGate>;
}
