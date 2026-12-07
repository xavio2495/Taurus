import Link from "next/link";
import type { Metadata } from "next";
import { Auction } from "./auction";

export const metadata: Metadata = { title: "Opening auction · Taurus (testnet demo)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="rounded border border-foreground/30 px-3 py-2 text-sm">
        <strong>Testnet.</strong> Demo only: nothing here has value.
      </p>
      <h1 className="mt-6 text-3xl font-semibold">Opening auction</h1>
      <p className="mt-2">
        Sealed bids, one price for everyone. Up to 16 bids. <Link className="underline" href="/">Back to Taurus</Link>
      </p>
      <Auction />
    </main>
  );
}
