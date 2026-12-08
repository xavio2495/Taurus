import type { Metadata } from "next";
import { Terminal } from "./terminal";

export const metadata: Metadata = { title: "Trade · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-3">
      <Terminal />
    </main>
  );
}
