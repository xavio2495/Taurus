import type { Metadata } from "next";
import { NewLaunch } from "./new";

export const metadata: Metadata = { title: "Create a token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <div className="max-w-2xl">
      <h1 className="text-lg font-bold">Create a token</h1>
      <NewLaunch />
      </div>
    </main>
  );
}
