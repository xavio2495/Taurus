import type { Metadata } from "next";
import { Terminal } from "./terminal";

export const metadata: Metadata = { title: "Trade · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-[96rem] px-2 py-2 sm:px-3">
      <Terminal />
    </main>
  );
}
