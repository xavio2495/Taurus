import type { Metadata } from "next";
import { NewLaunch } from "./new";

export const metadata: Metadata = { title: "Create a token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-4">
      <h1 className="text-lg font-bold">Create a token</h1>
      <NewLaunch />
    </main>
  );
}
