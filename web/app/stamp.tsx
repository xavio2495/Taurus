import { Badge } from "@/components/ui/badge";

const warn = "border-warn text-warn";

/** What the checker found. Never "All lines proved" unless the contracts around the rule are known to be fixed. */
export function Stamp({ warnings, canChange }: { warnings: number | null | undefined; canChange: boolean | null | undefined }) {
  if (warnings === undefined || canChange === undefined) return <Badge variant="outline">Checking the rule…</Badge>;
  if (canChange) return <Badge variant="outline" className={warn}>Contracts can change</Badge>;
  if (warnings === null) return <Badge variant="outline">Rule not checked</Badge>;
  if (warnings) return <Badge variant="outline" className={warn}>{warnings} warning{warnings > 1 ? "s" : ""}</Badge>;
  if (canChange === null) return <Badge variant="outline">Contracts not checked</Badge>;
  return <Badge variant="outline" className="border-proved text-proved">All lines proved</Badge>;
}

/** The same finding as a mark in the corner of a picture. */
export function Mark({ warnings, canChange }: { warnings: number | null | undefined; canChange: boolean | null | undefined }) {
  const [text, label, tone] =
    warnings === undefined || canChange === undefined ? ["…", "Checking the rule", "text-muted-foreground"]
    : canChange ? ["!", "Contracts can change", "border-warn text-warn"]
    : warnings === null ? ["?", "Rule not checked", "text-muted-foreground"]
    : warnings ? [String(warnings), `${warnings} warning${warnings > 1 ? "s" : ""}`, "border-warn text-warn"]
    : canChange === null ? ["?", "Contracts not checked", "text-muted-foreground"]
    : ["✓", "All lines proved", "border-proved text-proved"];
  return (
    <span title={label} className={`flex size-6 items-center justify-center rounded-full border-2 bg-background text-xs font-bold ${tone}`}>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
