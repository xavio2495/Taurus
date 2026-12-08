"use client";

// The write-once picture and description, for a launch that has none yet. The contract refuses a second write.
import { useState } from "react";
import { bytesToHex, parseAbi, type Address } from "viem";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LAUNCH } from "../deployments";
import { connect, send } from "../launch/wallet";
import type { Metadata } from "../metadata";
import { checkDetails, toWebp } from "../new/params";

const abi = parseAbi(["function set(uint256 launchId, string description, bytes image, string website, string x)"]);

export function Details({ launchId, saved }: { launchId: number; saved: (m: Metadata) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      const text = (name: string) => String(form.get(name) ?? "").trim();
      const [description, website, x] = [text("description"), text("website"), text("x")];
      const file = form.get("picture") as File;
      checkDetails(description, website, x);
      const image = file?.size ? await toWebp(file) : new Uint8Array();
      if (!description && !website && !x && !image.length) throw new Error("Add a picture, a description or a link first.");
      await send(await connect(), {
        address: LAUNCH.TokenMetadata as Address, abi, functionName: "set",
        args: [BigInt(launchId), description, bytesToHex(image), website, x],
      });
      saved({ description, image: image.length ? URL.createObjectURL(new Blob([image], { type: "image/webp" })) : undefined, links: [] });
    } catch (e) {
      const message = (e as Error).message;
      setError(message.includes("AlreadySet") ? "This token already has its details; they cannot be changed." : message.split("\n").slice(0, 3).join(" "));
    }
    setBusy(false);
  }

  return (
    <details className="border-t pt-3 text-sm">
      <summary className="cursor-pointer text-primary underline">Set picture and description</summary>
      <form className="mt-3 space-y-3" action={submit}>
        <p className="text-muted-foreground">This can be written once and never changed.</p>
        <label className="block">Picture (cropped square)<Input name="picture" type="file" accept="image/*" /></label>
        <label className="block">Description<Textarea name="description" maxLength={280} /></label>
        <label className="block">Website<Input name="website" placeholder="https://" /></label>
        <label className="block">X link<Input name="x" placeholder="https://x.com/" /></label>
        <Button type="submit" disabled={busy}>{busy ? "Working…" : "Save for good"}</Button>
        {error && <p role="alert" className="break-words text-warn">{error}</p>}
      </form>
    </details>
  );
}
