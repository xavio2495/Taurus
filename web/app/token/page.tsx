import type { Metadata } from "next";
import { Token } from "./token";

export const metadata: Metadata = { title: "Token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-4">
      <Token />
    </main>
  );
}
