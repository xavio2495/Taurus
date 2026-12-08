import type { Metadata } from "next";
import { MyTokens } from "./mine";

export const metadata: Metadata = { title: "My tokens · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <h1 className="mb-4 text-lg font-bold">My tokens</h1>
      <MyTokens />
    </main>
  );
}
