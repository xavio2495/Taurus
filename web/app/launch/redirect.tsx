"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function Redirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/trade${window.location.search}`);
  }, [router]);
  return (
    <p className="p-4">
      This page moved. <Link className="underline" href="/">All tokens</Link>
    </p>
  );
}
