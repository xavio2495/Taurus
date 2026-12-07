import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ThemeToggle } from "./theme";
import { WalletButton } from "./wallet/button";

// the wordmark where there is room, the bull alone where there is not; never both
function Logo() {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
      <img src="/brand/taurus-text-logo.svg" alt="Taurus" className="h-5 w-auto max-sm:hidden dark:invert" />
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
      <img src="/brand/taurus-icon.svg" alt="Taurus" className="size-8 sm:hidden dark:invert" />
    </>
  );
}

export function Header() {
  return (
    <header className="border-b">
      <nav aria-label="Main" className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center">
          <Logo />
        </Link>
        <Badge variant="outline">Testnet</Badge>
        <span className="grow" />
        <Link href="/new" className={buttonVariants({ size: "lg" })}>
          <span>
            Create<span className="max-sm:sr-only"> a token</span>
          </span>
        </Link>
        <WalletButton />
        <ThemeToggle />
      </nav>
    </header>
  );
}
