import type { Metadata } from "next";
import Link from "next/link";
import { Launch } from "./launch";

export const metadata: Metadata = { title: "Launch · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="mt-4">
        <Link className="underline" href="/">
          All launches
        </Link>
      </p>
      <Launch />
    </main>
  );
}
