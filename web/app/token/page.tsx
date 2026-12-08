import type { Metadata } from "next";
import { Token } from "./token";

export const metadata: Metadata = { title: "Token · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <Token />
    </main>
  );
}
