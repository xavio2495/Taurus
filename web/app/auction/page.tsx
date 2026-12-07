import Link from "next/link";
import type { Metadata } from "next";
import { Auction } from "./auction";

export const metadata: Metadata = { title: "Opening auction · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="page narrow">
      <h1 className="mt-6 text-3xl font-semibold">Opening auction</h1>
      <p className="mt-2">
        Sealed bids, one price for everyone. Up to 16 bids. <Link className="underline" href="/">Back to Taurus</Link>
      </p>
      <Auction />
    </main>
  );
}
