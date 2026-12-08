import Link from "next/link";
import type { Metadata } from "next";
import { Auction } from "./auction";

export const metadata: Metadata = { title: "Opening auction · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <div className="max-w-3xl">
      <h1 className="text-lg font-bold">Opening auction</h1>
      <p className="mt-2">
        Sealed bids, and one price for everyone who wins. <Link className="underline" href="/">Back to Taurus</Link>
      </p>
      <Auction />
      </div>
    </main>
  );
}
