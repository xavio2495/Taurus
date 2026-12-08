/** What the rule check could not promise, in words, above whatever would spend money. */
export function Warnings({ lines, before }: { lines: string[]; before: "trade" | "bid" }) {
  if (!lines.length) return null;
  return (
    <div role="alert" className="border border-warn p-2 text-sm text-warn">
      <p className="font-semibold">{lines.length} warning{lines.length > 1 ? "s" : ""} to read before you {before}:</p>
      <ul className="list-disc pl-4">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </div>
  );
}
