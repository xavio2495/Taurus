import type { Metadata } from "next";
import { Suspense } from "react";
import { Coins } from "./list";

export const metadata: Metadata = { title: "Coins · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <h1 className="mb-4 text-lg font-bold">Coins</h1>
      {/* the sort is in the address, which only the browser knows */}
      <Suspense>
        <Coins />
      </Suspense>
    </main>
  );
}
