import Link from "next/link";

/** A NAND gate with horns: the rule circuit is the bull. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M3 3c0 6 3 9 8 9M29 3c0 6-3 9-8 9" fill="none" stroke="var(--gold)" strokeWidth="3" strokeLinecap="round" />
      <path d="M9 10h14v7a7 7 0 0 1-14 0z" fill="var(--foreground)" />
      <circle cx="16" cy="27.5" r="2.75" fill="none" stroke="var(--foreground)" strokeWidth="2" />
    </svg>
  );
}

export function Header() {
  return (
    <header className="border-b border-line bg-surface">
      <nav aria-label="Main" className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-display text-lg font-extrabold">
          <Mark /> Taurus
        </Link>
        <span className="rounded-full bg-gold px-2.5 py-0.5 text-sm font-bold text-[var(--on-gold)]">Testnet</span>
        <span className="grow" />
        <Link href="/new" className="btn btn-primary">
          Create<span className="max-sm:sr-only">&nbsp;a token</span>
        </Link>
      </nav>
    </header>
  );
}
