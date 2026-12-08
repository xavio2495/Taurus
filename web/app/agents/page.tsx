import type { Metadata } from "next";
import { Bot, Terminal } from "lucide-react";
import { Panel } from "@/components/blocks";

export const metadata: Metadata = { title: "For agents · Taurus (Testnet)" };

const API = "https://taurus-check-api-msko3cnatq-el.a.run.app";

export default function Agents() {
  return (
    <main className="gutter py-4">
      <h1 className="mb-4 text-lg font-bold">For agents</h1>
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <Panel title={<><Terminal aria-hidden="true" className="size-4" /> taurus-check</>}>
          <p className="text-sm text-muted-foreground">A command and MCP tool: yes, or a refusal with the reasons. Anything short of every line proved is a refusal.</p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">{`git clone https://github.com/xavio2495/Taurus
cd Taurus/circuits && npm install --no-save viem
node agent/check-launch.js <launch id>`}</pre>
          <p className="mt-2 text-xs text-muted-foreground">npm package coming.</p>
          <a className="mt-2 inline-block text-sm underline" href="https://github.com/xavio2495/Taurus/tree/main/circuits" target="_blank" rel="noopener noreferrer">Source</a>
        </Panel>
        <Panel title={<><Bot aria-hidden="true" className="size-4" /> Check API (x402)</>}>
          <p className="text-sm text-muted-foreground">The same check as a paid HTTP call on testnet. An unpaid request answers 402 with the price.</p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs">{API}</pre>
          <a className="mt-2 inline-block text-sm underline" href={API} target="_blank" rel="noopener noreferrer">Open</a>
        </Panel>
      </div>
    </main>
  );
}
