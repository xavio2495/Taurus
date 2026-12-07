/**
 * The creator's on-chain picture; without one, a stand-in photo chosen by the token's address (a third-party
 * service), with the ticker's letters behind it in case that does not load.
 */
export function TokenImage({ src, token, symbol, className = "size-16" }: { src?: string; token: string; symbol: string; className?: string }) {
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden border bg-muted font-bold ${className}`}>
      <span aria-hidden="true">{symbol.slice(0, 2).toUpperCase()}</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a blob URL or a remote stand-in; the export has no image server */}
      <img
        src={src ?? `https://picsum.photos/seed/${token}/512/512`} alt="" loading="lazy" referrerPolicy="no-referrer"
        className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")}
      />
    </span>
  );
}
