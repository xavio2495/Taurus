import { Badge } from "@/components/ui/badge";

/** What the checker found, as shown on a tile and above a token's card. */
export function Stamp({ warnings }: { warnings: number | null | undefined }) {
  if (warnings === undefined) return <Badge variant="outline">Checking the rule…</Badge>;
  if (warnings === null) return <Badge variant="outline">Rule not checked</Badge>;
  return warnings ? (
    <Badge variant="outline" className="border-warn text-warn">
      {warnings} warning{warnings > 1 ? "s" : ""}
    </Badge>
  ) : (
    <Badge variant="outline" className="border-proved text-proved">All lines proved</Badge>
  );
}
