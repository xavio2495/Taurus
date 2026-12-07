// What a launcher says about their own token. All of it is untrusted: text is rendered as text, the image only
// from the returned bytes as a WebP blob, and none of it is part of the proved card.
import { hexToBytes, parseAbi, type Address } from "viem";
import { client } from "./chain";
import { LAUNCH } from "./deployments";
import { smallWebp } from "./webp";

const abi = parseAbi([
  "function get(uint256 launchId) view returns (bool isSet, string description, bytes image, string website, string x)",
]);

export type Metadata = { description: string; image?: string; links: { url: string; domain: string }[] };

const link = (url: string) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? [{ url: parsed.href, domain: parsed.hostname }] : [];
  } catch {
    return [];
  }
};

const cache = new Map<string, Promise<Metadata | null>>();

export function readMetadata(launchId: number | bigint): Promise<Metadata | null> {
  const key = String(launchId);
  let found = cache.get(key);
  if (!found) {
    found = client
      .readContract({ address: LAUNCH.TokenMetadata as Address, abi, functionName: "get", args: [BigInt(launchId)] })
      .then(([isSet, description, image, website, x]) => {
        if (!isSet) return null;
        const bytes = hexToBytes(image) as Uint8Array<ArrayBuffer>;
        return {
          description: description.replace(/\p{Cf}/gu, ""),
          image: smallWebp(bytes) ? URL.createObjectURL(new Blob([bytes], { type: "image/webp" })) : undefined,
          links: [...link(website), ...link(x)],
        };
      })
      .catch(() => {
        cache.delete(key);
        return null;
      });
    cache.set(key, found);
  }
  return found;
}
