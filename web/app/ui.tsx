// Small visual pieces used where a sentence would otherwise go.
import { Info } from "lucide-react";

/** A share of a whole as a ring, with the figures inside. */
export function Ring({ value, max, label, tone = "text-link", size = 40 }: { value: number; max: number; label: string; tone?: string; size?: number }) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const around = 2 * Math.PI * 16;
  return (
    <span className="inline-flex shrink-0" title={label} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="16" fill="none" stroke="var(--border)" strokeWidth="3" />
        <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor" strokeWidth="3" className={tone}
          strokeDasharray={`${share * around} ${around}`} transform="rotate(-90 18 18)" />
      </svg>
    </span>
  );
}

/** A small info mark that opens the longer explanation. */
export function Hint({ children, label = "What is this?" }: { children: React.ReactNode; label?: string }) {
  return (
    <details className="relative inline-block align-middle">
      <summary aria-label={label} className="flex size-6 cursor-pointer list-none items-center justify-center text-muted-foreground">
        <Info aria-hidden="true" className="size-3.5" />
      </summary>
      <div className="absolute left-0 z-20 mt-1 w-64 rounded-lg border bg-popover p-3 text-xs font-normal shadow-lg">{children}</div>
    </details>
  );
}
