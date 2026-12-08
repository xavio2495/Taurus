import type { Metadata } from "next";
import { Coins, Gavel, ShieldCheck } from "lucide-react";
import gas from "../../../contracts/deployments/gas-1952.json";
import { build } from "../../../circuits/rules/rules.js";
import { ADDRESSES, CONTRACTS, EXPLORER } from "../deployments";
import { OnChain } from "../on-chain";
import { RuleCard } from "../rule-card";

const section = "border p-4";
const heading = "cursor-pointer font-semibold";
const PROOF_SHA: Record<string, string | undefined> = {
  "Clearing netlist": ADDRESSES.proofNetlistSha256.clearing,
  "Funding netlist": ADDRESSES.proofNetlistSha256.funding,
};
// the source of everything we deployed is on Sourcify; Permit2 is not ours
const link = (address: string) => (address === ADDRESSES.Permit2 ? EXPLORER + address : `https://repo.sourcify.dev/1952/${address}`);

export const metadata: Metadata = { title: "About · Taurus (Testnet)" };

export default function About() {
  return (
    <main className="gutter py-4">
      <div className="max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG */}
        <img src="/brand/taurus-icon.svg" alt="Taurus" className="size-12 dark:invert" />
        <h1 className="text-lg font-bold">How a token works here</h1>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          [Gavel, "One opening price", "Sealed bids; every winner pays the same."],
          [ShieldCheck, "A rule you can check", "Your browser runs it on every input."],
          [Coins, "Claims with money on them", "Break one: you get half, half burns."],
        ].map(([Icon, head, line]) => {
          const I = Icon as typeof Gavel;
          return (
            <li key={head as string} className="border p-4">
              <I aria-hidden="true" className="size-8 text-primary" />
              <h2 className="mt-2 font-semibold">{head as string}</h2>
              <p className="text-sm text-muted-foreground">{line as string}</p>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-muted-foreground">“Checked” means the proved lines and nothing else: not price, liquidity or what holders do.</p>

      <details className={section}>
        <summary className={heading}>Two example rules, checked now</summary>
        <div className="mt-3 space-y-4">
          <RuleCard title="Example: honest rule" hex={build(false).bytes.toString("hex")} circuit={ADDRESSES.honestCircuitId} />
          <RuleCard title="Example: trap rule" hex={build(true).bytes.toString("hex")} circuit={ADDRESSES.trapCircuitId} />
        </div>
      </details>

      <details className={section}>
        <summary className={heading}>Gas</summary>
        <table className="mt-2 w-full text-left text-sm">
          <thead>
            <tr>
              <th>Action</th>
              <th className="text-right">Gas</th>
              <th className="pl-4">Measured as</th>
            </tr>
          </thead>
          <tbody>
            {gas.rows.map((row) => (
              <tr key={row.action} >
                <td className="py-1">
                  {row.action}
                  {"staged" in row && " (staged: uploaded in parts)"}
                </td>
                <td className="text-right font-mono">{row.gas.toLocaleString("en-US")}</td>
                <td className="pl-4">{"tx" in row ? "testnet transaction" : row.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-sm">
          Rows from tests are execution gas only. Our testnet processor uses less gas than TapeOut on mainnet, so rows that run a circuit are not mainnet costs.
        </p>
      </details>

      <details className={section}>
        <summary className={heading}>Contract addresses</summary>
        <dl className="mt-2 space-y-3">
          {CONTRACTS.map(([name, role, address]) => (
            <div key={name}>
              <dt className="font-medium">
                {name} <span className="font-normal opacity-70">({role})</span>
              </dt>
              <dd className="break-all font-mono text-sm">
                {address ? (
                  <>
                    <a className="underline" href={link(address.split(" ")[0])} target="_blank" rel="noopener noreferrer">
                      {address}
                    </a>
                    <OnChain
                      address={address.split(" ")[0] as `0x${string}`}
                      circuit={Number(address.split("#")[1]) || undefined}
                      proofSha={PROOF_SHA[name]}
                    />
                  </>
                ) : (
                  "not deployed"
                )}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      </div>
    </main>
  );
}
