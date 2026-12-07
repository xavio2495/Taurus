"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { client, processorAbi } from "./chain";

// what the chain holds for one row of the address list
export function OnChain({ address, circuit }: { address: Address; circuit?: number }) {
  const [text, setText] = useState("reading the chain…");

  useEffect(() => {
    const read = circuit
      ? client
          .readContract({ address, abi: processorAbi, functionName: "circuitInfo", args: [BigInt(circuit)] })
          .then(([nIn, nOut, , gates]) => `on chain: ${nIn} inputs, ${nOut} outputs, ${gates} gates`)
      : client
          .getCode({ address })
          .then((code) => (code ? `on chain: ${(code.length - 2) / 2} bytes of code` : "no code at this address"));
    read.then(setText, () => setText("could not read the chain"));
  }, [address, circuit]);

  return <span className="block font-sans text-xs opacity-70">{text}</span>;
}
