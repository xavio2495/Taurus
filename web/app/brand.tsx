import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Search } from "./search";
import { ThemeToggle } from "./theme";
import { Ticker } from "./ticker";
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

const NAV = [["Coins", "/"], ["Create", "/new"], ["Auctions", "/?tab=auctions"], ["About", "/about"]];

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b bg-background">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2">
        <Link href="/" className="flex items-center">
          <Logo />
        </Link>
        <Badge variant="outline">Testnet</Badge>
        <nav aria-label="Main" className="flex gap-1 text-sm max-md:order-last max-md:basis-full">
          {NAV.map(([label, href]) => (
            <Link key={label} href={href} className={buttonVariants({ variant: "ghost" })}>
              {label}
            </Link>
          ))}
        </nav>
        <Search />
        <span className="grow" />
        <ThemeToggle />
        <WalletButton />
        <Link href="/new" className={buttonVariants({ size: "lg", className: "max-sm:hidden" })}>
          Create a token
        </Link>
      </div>
      <Ticker />
    </header>
  );
}
