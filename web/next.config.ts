import type { NextConfig } from "next";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

// cached check results are thrown away whenever the checker changes
const checker = createHash("sha256");
for (const file of ["check.js", "card.js", "chain.js", "../rules/schema.js"]) {
  checker.update(readFileSync(path.join(__dirname, "../circuits/checker", file)));
}

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  // static files only, so the site can be served from any file host or container
  output: "export",
  env: { NEXT_PUBLIC_CHECKER: checker.digest("hex").slice(0, 12) },
  turbopack: {
    // the checker lives in ../circuits
    root: path.join(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
