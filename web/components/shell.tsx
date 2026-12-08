"use client";

// The frame around every page: a sidebar that folds to icons, and a curved panel with the top bar inside it.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Bot, Coins, Gavel, Home, Info, KeyRound, ListChecks, PlusCircle, Sparkles, Wallet, Code2, Blocks, Fuel } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { client } from "@/app/chain";
import { Search } from "@/app/search";
import { ThemeToggle } from "@/app/theme";
import { Ticker } from "@/app/ticker";
import { WalletButton } from "@/app/wallet/button";
import { WalletPicker } from "@/app/wallet/picker";

const GROUPS = [
  ["General", [["Home", "/", Home], ["Coins", "/coins", Coins], ["New launches", "/coins?tab=new", Sparkles]]],
  ["Token", [["Create", "/new", PlusCircle], ["Auctions", "/coins?tab=auctions", Gavel]]],
  ["Personal", [["My tokens", "/my-tokens", ListChecks], ["My bids", "/my-bids", KeyRound], ["Wallet", "/wallet", Wallet]]],
  ["Extra", [["For agents", "/agents", Bot], ["About", "/about", Info], ["GitHub", "https://github.com/xavio2495/Taurus", Code2]]],
] as const;

// the wordmark when open, the bull when folded; never both
function Logo() {
  return (
    <Link href="/" className="flex h-8 items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
      <img src="/brand/taurus-text-logo.svg" alt="Taurus" className="h-4 w-auto dark:invert group-data-[collapsible=icon]:hidden" />
      {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
      <img src="/brand/taurus-icon.svg" alt="Taurus" className="hidden size-8 dark:invert group-data-[collapsible=icon]:block" />
      <Badge variant="outline" className="ml-auto group-data-[collapsible=icon]:hidden">Testnet</Badge>
    </Link>
  );
}

function Nav() {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <Logo />
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map(([label, items]) => (
          <SidebarGroup key={label}>
            <SidebarGroupLabel>{label}</SidebarGroupLabel>
            <SidebarMenu>
              {items.map(([name, href, Icon]) => (
                <SidebarMenuItem key={name}>
                  <SidebarMenuButton
                    tooltip={name} isActive={href === path} onClick={() => setOpenMobile(false)}
                    render={href.startsWith("http") ? <a href={href} target="_blank" rel="noopener noreferrer" /> : <Link href={href} />}
                  >
                    <Icon aria-hidden="true" />
                    <span>{name}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <WalletButton card />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

// the latest block and the gas price, read live
function Network() {
  const [now, setNow] = useState<{ block: bigint; gas: bigint }>();
  useEffect(() => {
    const read = () =>
      !document.hidden &&
      Promise.all([client.getBlockNumber({ cacheTime: 0 }), client.getGasPrice()]).then(([block, gas]) => setNow({ block, gas }), () => {});
    const first = setTimeout(read);
    const timer = setInterval(read, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  const chip = "flex items-center gap-1 rounded-full border px-3 py-1 text-xs tabular-nums";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={chip}><span aria-hidden="true" className="size-2 rounded-full bg-proved" /> X Layer testnet</span>
      <span className={`${chip} max-md:hidden`} title="Latest block"><Blocks aria-hidden="true" className="size-3" /> {now ? now.block.toLocaleString("en-US") : "…"}</span>
      <span className={`${chip} max-md:hidden`} title="Gas price"><Fuel aria-hidden="true" className="size-3" /> {now ? `${(Number(now.gas) / 1e9).toFixed(3)} gwei` : "…"}</span>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <Nav />
        <SidebarInset className="min-w-0 md:overflow-hidden md:border">
          <header className="flex flex-wrap items-center gap-3 px-4 pt-3 md:px-6">
            <SidebarTrigger />
            {/* the sidebar is a drawer on a phone, so the mark stands here */}
            <Link href="/" className="md:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
              <img src="/brand/taurus-icon.svg" alt="Taurus" className="size-8 dark:invert" />
            </Link>
            <Network />
            <span className="grow" />
            <Search />
            <ThemeToggle />
          </header>
          <div className="flex min-w-0 items-center gap-3 px-4 py-2 md:px-6">
            <div className="min-w-0 flex-1 overflow-hidden">
              <Ticker />
            </div>
            <WalletButton />
          </div>
          {children}
        </SidebarInset>
      </SidebarProvider>
      <WalletPicker />
    </TooltipProvider>
  );
}
