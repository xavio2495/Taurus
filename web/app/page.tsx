import { build } from "../../circuits/rules/rules.js";
import { CONTRACTS, EXPLORER } from "./deployments";
import { RuleCard } from "./rule-card";

const section = "mt-10";
const heading = "text-xl font-semibold";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8">
      <p className="rounded border border-foreground/30 px-3 py-2 text-sm">
        <strong>Testnet</strong>
      </p>
      <h1 className="mt-6 text-3xl font-semibold">Taurus</h1>
      <p className="mt-2">
        A sealed one-price opening auction, then Uniswap v4 trading under rules your browser checks on every input.
      </p>

      <section className={section}>
        <h2 className={heading}>Trading rules</h2>
        <p className="mt-2 mb-4">
          Your browser runs these two example netlists now. They are built into this page, not read from a chain.
          “Checked” covers the proved lines and nothing else: it says nothing about price, liquidity or what holders do.
        </p>
        <div className="space-y-4">
          <RuleCard title="Example: honest rule" hex={build(false).bytes.toString("hex")} />
          <RuleCard title="Example: trap rule" hex={build(true).bytes.toString("hex")} />
        </div>
      </section>

      <section className={section}>
        <h2 className={heading}>Opening auction</h2>
        <p className="mt-2">Not deployed. There is no auction, no bids and no clearing price yet.</p>
      </section>

      <section className={section}>
        <h2 className={heading}>Rule phase</h2>
        <p className="mt-2">Not deployed. No pool exists, so there is no live phase to show.</p>
      </section>

      <section className={section}>
        <h2 className={heading}>Addresses</h2>
        <dl className="mt-2 space-y-3">
          {CONTRACTS.map(([name, role, address]) => (
            <div key={name}>
              <dt className="font-medium">
                {name} <span className="font-normal opacity-70">({role})</span>
              </dt>
              <dd className="break-all font-mono text-sm">
                {address ? (
                  <a className="underline" href={EXPLORER + address.split(" ")[0]} target="_blank" rel="noopener noreferrer">
                    {address}
                  </a>
                ) : (
                  "not deployed"
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
