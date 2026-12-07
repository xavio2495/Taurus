// A few kilobytes of WebP can declare a picture of hundreds of megabytes once decoded, so the declared size is
// read from the file's own headers before a browser is asked to draw it.
const MAX_SIDE = 1024;

export function smallWebp(b: Uint8Array): boolean {
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  if (b.length < 30 || text(0) !== "RIFF" || text(8) !== "WEBP") return false;
  const le = (at: number, n: number) => b.subarray(at, at + n).reduceRight((sum, byte) => sum * 256 + byte, 0);
  let seen = false;
  for (let at = 12; at + 8 <= b.length; ) {
    const [kind, size, data] = [text(at), le(at + 4, 4), at + 8];
    let width = 0;
    let height = 0;
    if (kind === "VP8X") [width, height] = [le(data + 4, 3) + 1, le(data + 7, 3) + 1];
    else if (kind === "VP8 ") [width, height] = [le(data + 6, 2) & 0x3fff, le(data + 8, 2) & 0x3fff];
    else if (kind === "VP8L") {
      const bits = le(data + 1, 4);
      [width, height] = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    } else if (kind === "ANMF") return false; // animation is never produced here
    if (kind.startsWith("VP8")) {
      if (!(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE)) return false;
      seen = true;
    }
    at = data + size + (size & 1);
  }
  return seen;
}
