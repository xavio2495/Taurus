import Link from "next/link";
import { Badge } from "@/components/ui/badge";

export function Footer() {
  return (
    <footer className="gutter mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t py-3 text-xs">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
      <img src="/brand/taurus-icon.svg" alt="Taurus" className="size-6 dark:invert" />
      <Badge variant="outline">Testnet</Badge>
      <span className="grow" />
      <Link className="underline" href="/about">About</Link>
      <a className="underline" href="https://github.com/xavio2495/Taurus" target="_blank" rel="noopener noreferrer">GitHub</a>
      <a className="underline" href="https://taurus-check-api-msko3cnatq-el.a.run.app" target="_blank" rel="noopener noreferrer"
        title="The same rule check as a paid API for agents (x402, testnet)">
        Check API (x402)
      </a>
    </footer>
  );
}
