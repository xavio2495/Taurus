import Link from "next/link";
import { build } from "../../circuits/rules/rules.js";
import { ADDRESSES, CONTRACTS, EXPLORER } from "./deployments";
import { OnChain } from "./on-chain";
import { RuleCard } from "./rule-card";

const section = "mt-10";
const heading = "text-xl font-semibold";
// these two are source-verified on Sourcify only
const SOURCIFY = [ADDRESSES.PoolManager, ADDRESSES.PositionManager];
const link = (address: string) =>
  SOURCIFY.includes(address) ? `https://repo.sourcify.dev/1952/${address}` : EXPLORER + address;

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
          Your browser reads these two example netlists from the testnet processor and checks them now.
          “Checked” covers the proved lines and nothing else: it says nothing about price, liquidity or what holders do.
        </p>
        <div className="space-y-4">
          <RuleCard title="Example: honest rule" hex={build(false).bytes.toString("hex")} circuit={ADDRESSES.honestCircuitId} />
          <RuleCard title="Example: trap rule" hex={build(true).bytes.toString("hex")} circuit={ADDRESSES.trapCircuitId} />
        </div>
      </section>

      <section className={section}>
        <h2 className={heading}>Opening auction</h2>
        <p className="mt-2">
          A demo auction sells a valueless test token. <Link className="underline" href="/auction">Open the auction</Link>.
        </p>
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
                  <>
                    <a className="underline" href={link(address.split(" ")[0])} target="_blank" rel="noopener noreferrer">
                      {address}
                    </a>
                    <OnChain
                      address={address.split(" ")[0] as `0x${string}`}
                      circuit={Number(address.split("#")[1]) || undefined}
                    />
                  </>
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
