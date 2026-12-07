"use client";

import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useLaunches } from "./launches";

/** Find a token by name, ticker or address. */
export function Search() {
  const launches = useLaunches();
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const found = q && Array.isArray(launches)
    ? launches.filter((l) => l.name.toLowerCase().includes(q) || l.symbol.toLowerCase().includes(q) || l.token.toLowerCase().startsWith(q)).slice(0, 8)
    : [];
  return (
    <div className="relative min-w-0 flex-1 max-lg:order-last max-lg:basis-full lg:max-w-sm">
      <Input
        type="search" aria-label="Search by name, ticker or address" placeholder="Search name, ticker or address"
        value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setText("")}
      />
      {q && (
        <ul className="absolute inset-x-0 top-full z-40 mt-1 border bg-popover text-sm shadow-lg">
          {found.map((l) => (
            <li key={l.id}>
              <Link href={`/launch?id=${l.id}`} className="flex justify-between gap-2 px-3 py-2 hover:bg-muted" onClick={() => setText("")}>
                <bdi className="truncate">{l.name}</bdi>
                <bdi className="text-muted-foreground">{l.symbol}</bdi>
              </Link>
            </li>
          ))}
          {!found.length && <li className="px-3 py-2 text-muted-foreground">Nothing matches.</li>}
        </ul>
      )}
    </div>
  );
}
