import type { Metadata } from "next";
import Link from "next/link";
import { NewLaunch } from "./new";

export const metadata: Metadata = { title: "Create a token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="mt-4">
        <Link className="underline" href="/">
          All tokens
        </Link>
      </p>
      <h1 className="mt-4 text-3xl font-semibold">Create a token</h1>
      <NewLaunch />
    </main>
  );
}
