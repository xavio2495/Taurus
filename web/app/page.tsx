import Link from "next/link";
import { Feed } from "./feed";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <h1 className="max-w-2xl text-3xl font-bold text-balance">Tokens that show their trading rules before you buy</h1>
      <p className="mt-2 mb-6 max-w-2xl text-muted-foreground">
        Your browser checks each token&apos;s rule on every input. The stamp counts the lines it could not prove. It says
        nothing about price or what holders do.
      </p>
      <Feed />
      <p className="mt-10 text-sm">
        <Link className="underline" href="/about">Under the hood: example rules, gas and contract addresses</Link>
      </p>
    </main>
  );
}
