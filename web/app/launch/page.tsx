import type { Metadata } from "next";
import Link from "next/link";
import { Launch } from "./launch";

export const metadata: Metadata = { title: "Launch · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6">
      <p className="mb-4 text-sm">
        <Link className="underline" href="/">
          All tokens
        </Link>
      </p>
      <Launch />
    </main>
  );
}
