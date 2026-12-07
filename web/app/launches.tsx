"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { client, factoryAbi, tokenAbi } from "./chain";
import { LAUNCH } from "./deployments";

const factory = { address: LAUNCH.LaunchFactory as Address, abi: factoryAbi };

type Row = { id: number; name: string; symbol: string; auction: boolean };

async function read(): Promise<Row[]> {
  const count = Number(await client.readContract({ ...factory, functionName: "count" }));
  return Promise.all(
    // newest first
    Array.from({ length: count }, (_, i) => count - 1 - i).map(async (id) => {
      const l = await client.readContract({ ...factory, functionName: "getLaunch", args: [BigInt(id)] });
      const [name, symbol] = await Promise.all([
        client.readContract({ address: l.token, abi: tokenAbi, functionName: "name" }),
        client.readContract({ address: l.token, abi: tokenAbi, functionName: "symbol" }),
      ]);
      return { id, name, symbol, auction: BigInt(l.auction) !== BigInt(0) };
    }),
  );
}

export function Launches() {
  const [rows, setRows] = useState<Row[] | "error">();
  useEffect(() => {
    read().then(setRows, () => setRows("error"));
  }, []);

  if (!rows) return <p className="mt-2">Reading the factory…</p>;
  if (rows === "error") return <p className="mt-2">Could not read the factory on testnet.</p>;
  if (!rows.length) return <p className="mt-2">No launches yet.</p>;
  return (
    <ul className="mt-2 space-y-1">
      {rows.map((r) => (
        <li key={r.id}>
          <Link className="underline" href={`/launch?id=${r.id}`}>
            #{r.id} {r.name} ({r.symbol})
          </Link>
          {r.auction && " · opening auction"}
        </li>
      ))}
    </ul>
  );
}
