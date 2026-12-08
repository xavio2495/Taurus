"use client";

import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { encodeAbiParameters, formatUnits, keccak256, parseAbi, toHex, type Address, type Hex } from "viem";
import { CLAIMS } from "../../../circuits/checker/card.js";
import { fetchBonds } from "../../../circuits/checker/chain.js";
import { check } from "../../../circuits/checker/check.js";
import { counterexample } from "../../../circuits/checker/refute.js";
import { CHECK_RPCS, client, tokenAbi } from "../chain";
import { CHAIN_ID, LAUNCH } from "../deployments";
import { span } from "../format";
import { Hint, Ring } from "../ui";
import { connect, margin, retry, within } from "./wallet";

const bondAbi = parseAbi([
  "function isReached(uint256 circuitId, uint8 state) view returns (bool)",
  "function reach(uint256 circuitId, uint8 from, uint24 x) returns (uint8)",
  "function committedAt(bytes32) view returns (uint256)",
  "function commit(bytes32 hash)",
  "function refute(uint256 claimId, uint8 state, uint24 x, uint24 y, bytes32 salt)",
]);
const bondContract = LAUNCH.LaunchBond as Address;
const NATIVE = /^0x0{40}$/;
const red = "text-warn";

type Result = ReturnType<typeof check>;
type Found = NonNullable<ReturnType<typeof counterexample>>;
type Bond = Awaited<ReturnType<typeof fetchBonds>>[number] & { money: string };

async function read(launchId: bigint): Promise<Bond[]> {
  const bonds = await fetchBonds(CHECK_RPCS, bondContract, launchId);
  return Promise.all(
    bonds.map(async (b) => {
      if (NATIVE.test(b.currency)) return { ...b, money: `${formatUnits(b.amount, 18)} OKB` };
      const address = b.currency as Address;
      const [symbol, decimals] = await Promise.all([
        client.readContract({ address, abi: tokenAbi, functionName: "symbol" }),
        client.readContract({ address, abi: tokenAbi, functionName: "decimals" }),
      ]);
      return { ...b, money: `${formatUnits(b.amount, decimals)} ${symbol}` };
    }),
  );
}

// reach() for each state on the way, then commit, wait a block, refute
async function refute(claimId: number, circuitId: bigint, found: Found, say: (s: string) => void) {
  const wallet = await connect();
  const account = wallet.account.address;
  const send = async (functionName: "reach" | "commit" | "refute", args: readonly unknown[], label: string) => {
    const call = { address: bondContract, abi: bondAbi, functionName, args, account } as never;
    const gas = await retry(() => client.estimateContractGas(call), 8);
    say(`${label}: confirm in your wallet…`);
    const hash = await wallet.writeContract({ ...(call as object), account: wallet.account, gas: margin(gas) } as never);
    const receipt = await client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${label} failed: ${hash}`);
    return hash;
  };

  const states = [...found.path.map((p) => p.from), found.state];
  for (const [i, step] of found.path.entries()) {
    const done = await client.readContract({
      address: bondContract, abi: bondAbi, functionName: "isReached", args: [circuitId, states[i + 1]],
    });
    if (!done) await send("reach", [circuitId, step.from, step.x], `Step ${i + 1} of ${found.path.length} to the rule state`);
  }

  // the salt is stored before the commit, so a reload can still finish the refutation
  const key = `taurus:refute:${CHAIN_ID}:${bondContract}:${claimId}:${account}`;
  const salt = (localStorage.getItem(key) as Hex | null) ?? toHex(crypto.getRandomValues(new Uint8Array(32)));
  localStorage.setItem(key, salt);
  const hash = keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "uint256" }, { type: "uint8" }, { type: "uint24" }, { type: "uint24" }, { type: "bytes32" }],
      [account, BigInt(claimId), found.state, found.x, found.y, salt],
    ),
  );
  const committed = () => client.readContract({ address: bondContract, abi: bondAbi, functionName: "committedAt", args: [hash] });
  if ((await committed()) === BigInt(0)) await send("commit", [hash], "Commit");
  say("Waiting for the next block…");
  const at = await retry(async () => {
    const block = await committed();
    if (block === BigInt(0)) throw new Error("the commit is not visible yet");
    return block;
  }, 8);
  while ((await client.getBlockNumber({ cacheTime: 0 })) <= at) await new Promise((done) => setTimeout(done, 1000));
  return send("refute", [BigInt(claimId), found.state, found.x, found.y, salt], "Refute");
}

export function Bonds({ launchId, circuitId, r }: { launchId: bigint; circuitId: bigint; r: Result }) {
  const [bonds, setBonds] = useState<Bond[] | "error">();
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    within(read(launchId)).then(
      (b) => {
        setNow(Date.now() / 1000);
        setBonds(b);
      },
      () => setBonds("error"),
    );
  }, [launchId]);
  useEffect(() => {
    const timer = setTimeout(refresh);
    return () => clearTimeout(timer);
  }, [refresh]);

  async function run(claimId: number, found: Found) {
    setBusy(true);
    setError("");
    try {
      const hash = await refute(claimId, circuitId, found, setStatus);
      setStatus(`Refuted. You received half of the bond; half was burned. Transaction ${hash}`);
      refresh();
    } catch (e) {
      setStatus("");
      setError((e as Error).message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  return (
    <section className="border p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        Bonded claims
        <Hint label="What a bond is">
          The creator puts money behind a line of the card. One input that breaks it takes the money: you receive half; half is
          burned. Otherwise it goes back to them after the window.
        </Hint>
      </h2>
      {!bonds && <p className="mt-2 text-sm text-muted-foreground">Reading the bonds…</p>}
      {bonds === "error" && <p className="mt-2 text-sm">Could not read the bonds on testnet.</p>}
      {Array.isArray(bonds) && !bonds.length && <p className="mt-2 text-sm text-muted-foreground">None posted.</p>}
      <ul className="mt-2 space-y-3">
        {Array.isArray(bonds) &&
          bonds.map((b) => {
            const open = !b.closed && b.end > now;
            const found = open ? counterexample(r, b.kind, b.param) : null;
            const when = new Date(b.end * 1000).toLocaleString();
            return (
              <li key={b.id} className="flex gap-3">
                <Ring
                  value={open ? b.end - now : 0} max={86_400} tone={found ? "text-warn" : "text-primary"}
                  label={b.closed ? "Closed: the bond was taken or returned" : open ? `Refutable until ${when}` : `The window ended ${when}`}
                />
                <div className="min-w-0">
                  <p className="font-semibold tabular-nums">
                    {b.money} <span className="font-normal text-muted-foreground">{b.closed ? "closed" : open ? `${span(b.end - now)} left` : "ended"}</span>
                  </p>
                  <p className="text-sm">{CLAIMS[b.kind as keyof typeof CLAIMS](b.param)}</p>
                  {open && !found && <p className="text-xs text-muted-foreground">No input found that breaks it.</p>}
                  {found && (
                    <>
                      <p className={`text-sm ${red}`}>An input breaks this. Refute it: you receive half; half is burned.</p>
                      <Button size="lg" className="mt-2" disabled={busy} onClick={() => run(b.id, found)}>
                        Refute
                      </Button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
      </ul>
      {status && <p role="status" className="mt-3 text-sm break-words">{status}</p>}
      {error && <p role="alert" className={`mt-3 text-sm break-words ${red}`}>{error}</p>}
    </section>
  );
}
