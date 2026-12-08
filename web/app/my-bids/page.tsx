import type { Metadata } from "next";
import { MyBids } from "./bids";

export const metadata: Metadata = { title: "My bids · Taurus (Testnet)" };

export default function Page() {
  return (
    <main className="gutter py-4">
      <h1 className="mb-4 text-lg font-bold">My bids</h1>
      <MyBids />
    </main>
  );
}
