import Link from "next/link";
import { Suspense } from "react";
import { Coins } from "./coins";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-4">
      <h1 className="text-lg font-bold text-balance">Tokens that show their trading rules before you buy</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        Your browser checks each token&apos;s rule on every input. The mark counts the lines it could not prove. It says
        nothing about price or what holders do.
      </p>
      {/* the chosen tab is in the address, which only the browser knows */}
      <Suspense>
        <Coins />
      </Suspense>
      <p className="mt-8 text-sm">
        <Link className="underline" href="/about">Under the hood: example rules, gas and contract addresses</Link>
      </p>
    </main>
  );
}
