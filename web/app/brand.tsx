import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { WalletButton } from "./wallet/button";

/** A NAND gate with horns: the rule circuit is the bull. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor">
      <path d="M3 3c0 6 3 9 8 9M29 3c0 6-3 9-8 9" strokeWidth="3" strokeLinecap="round" />
      <path d="M9 10h14v7a7 7 0 0 1-14 0z" fill="currentColor" stroke="none" />
      <circle cx="16" cy="27.5" r="2.75" strokeWidth="2" />
    </svg>
  );
}

export function Header() {
  return (
    <header className="border-b">
      <nav aria-label="Main" className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold">
          <Mark /> Taurus
        </Link>
        <Badge variant="outline">Testnet</Badge>
        <span className="grow" />
        <Link href="/new" className={buttonVariants({ size: "lg" })}>
          <span>
            Create<span className="max-sm:sr-only"> a token</span>
          </span>
        </Link>
        <WalletButton />
      </nav>
    </header>
  );
}
