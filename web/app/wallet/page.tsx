import type { Metadata } from "next";
import { Wallet } from "./balances";

export const metadata: Metadata = { title: "Wallet · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <h1 className="mb-4 text-lg font-bold">Wallet</h1>
      <Wallet />
    </main>
  );
}
