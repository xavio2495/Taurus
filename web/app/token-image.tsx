/** The launcher's picture, or the ticker's first letters. */
export function TokenImage({ src, symbol, className = "size-16" }: { src?: string; symbol: string; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a blob URL, which the image component cannot take
    <img src={src} alt="" className={`${className} shrink-0 border object-cover`} />
  ) : (
    <span aria-hidden="true" className={`${className} flex shrink-0 items-center justify-center border bg-muted text-lg font-bold`}>
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}
