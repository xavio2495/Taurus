import type { Metadata } from "next";
import Link from "next/link";
import { build } from "../../../circuits/rules/rules.js";
import { NewLaunch } from "./new";

export const metadata: Metadata = { title: "Launch a token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="rounded border border-foreground/30 px-3 py-2 text-sm">
        <strong>Testnet</strong>
      </p>
      <p className="mt-4">
        <Link className="underline" href="/">
          All launches
        </Link>
      </p>
      <h1 className="mt-4 text-3xl font-semibold">Launch a token</h1>
      <NewLaunch honest={build(false).bytes.toString("hex")} />
    </main>
  );
}
