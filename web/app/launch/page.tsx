import type { Metadata } from "next";
import { Redirect } from "./redirect";

export const metadata: Metadata = { title: "Taurus (Testnet)" };

// old links keep working: /launch?id= is the trade page now
export default function Page() {
  return <Redirect />;
}
