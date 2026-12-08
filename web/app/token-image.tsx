/**
 * The creator's on-chain picture; without one, a stand-in photo chosen by the token's address (a third-party
 * service), with the ticker's letters behind it in case that does not load.
 */
export function TokenImage({ src, token, symbol, className = "size-16", pixels = 128, first = false }: {
  src?: string; token: string; symbol: string; className?: string;
  /** how large a stand-in to ask for */ pixels?: number;
  /** in view when the page opens, so not lazy */ first?: boolean;
}) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden border bg-muted font-bold ${className}`}>
      <span aria-hidden="true">{symbol.slice(0, 2).toUpperCase()}</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL or a remote stand-in; the export has no image server */}
      <img
        src={src ?? `https://picsum.photos/seed/${token}/${pixels}/${pixels}`} alt="" referrerPolicy="no-referrer"
        loading={first ? "eager" : "lazy"} fetchPriority={first ? "high" : "auto"}
        className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")}
      />
    </span>
  );
}
