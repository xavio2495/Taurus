"use client";

import { useEffect, useState } from "react";
import { bytesToHex, hexToBytes, type Address } from "viem";
import { client, processorAbi } from "./chain";

// what the chain holds for one row of the address list
export function OnChain({ address, circuit, proofSha }: { address: Address; circuit?: number; proofSha?: string }) {
  const [text, setText] = useState("reading the chain…");

  useEffect(() => {
    const info = async (id: bigint) => {
      const read = { address, abi: processorAbi, args: [id] } as const;
      const [nIn, nOut, , gates] = await client.readContract({ ...read, functionName: "circuitInfo" });
      const shape = `on chain: ${nIn} inputs, ${nOut} outputs, ${gates} gates`;
      if (!proofSha) return shape;
      const bytes = hexToBytes(await client.readContract({ ...read, functionName: "netlist" })) as Uint8Array<ArrayBuffer>;
      const sha = bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).slice(2);
      return `${shape}. ${sha === proofSha ? "This is the netlist the proof uses (sha256 matches)." : "NOT the netlist the proof uses (sha256 differs)."}`;
    };
    const read = circuit
      ? info(BigInt(circuit))
      : client
          .getCode({ address })
          .then((code) => (code ? `on chain: ${(code.length - 2) / 2} bytes of code` : "no code at this address"));
    read.then(setText, () => setText("could not read the chain"));
  }, [address, circuit, proofSha]);

  return <span className="block font-sans text-xs opacity-70">{text}</span>;
}
