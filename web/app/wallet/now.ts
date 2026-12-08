import { useEffect, useState } from "react";
import { client } from "../chain";

/** The chain's time in seconds (contracts go by it, not by this computer), refreshed so countdowns move. 0 until read. */
export function useNow(every = 15_000) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    let skew: number | undefined;
    const tick = () => skew !== undefined && setNow(Math.floor(Date.now() / 1000) + skew);
    client.getBlock().then((b) => {
      skew = Number(b.timestamp) - Math.floor(Date.now() / 1000);
      tick();
    }, () => {});
    const timer = setInterval(tick, every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
