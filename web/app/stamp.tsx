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
