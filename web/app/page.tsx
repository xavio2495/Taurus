import Link from "next/link";
import { Suspense } from "react";
import { Coins } from "./coins";
import { Hint } from "./ui";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-4">
      <h1 className="mb-3 flex flex-wrap items-center gap-2 text-lg font-bold">
        Trading rules you can check before you buy
        <Hint label="What the mark on each token means">
          Your browser checks each token&apos;s rule on every input. The mark counts the lines it could not prove. It says
          nothing about price or what holders do. <Link className="underline" href="/about">More</Link>
        </Hint>
      </h1>
      {/* the chosen tab is in the address, which only the browser knows */}
      <Suspense>
        <Coins />
      </Suspense>
    </main>
  );
}
