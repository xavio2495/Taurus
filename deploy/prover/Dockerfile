# Operator prover for the Taurus testnet auctions: one pass per run (Cloud Run job, started by Cloud Scheduler).
# Build context: the repository root. Secrets KEY and PROVER_SECRET come from the environment at run time.
FROM node:24-slim
WORKDIR /app
COPY circuits/ circuits/
COPY contracts/deployments/ contracts/deployments/
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --omit=dev --no-audit --no-fund
COPY web/app/ web/app/
COPY zk/package.json zk/package-lock.json zk/
RUN cd zk && npm ci --omit=dev --no-audit --no-fund
COPY zk/ zk/
# the proving key and witness generator, checked against their pinned hashes, so a run never downloads them
RUN cd zk && node -e 'import("./release.js").then(async r=>{await r.asset("auction.zkey","out/auction.zkey");await r.asset("auction.wasm","out/auction_js/auction.wasm")})'
RUN chown -R node:node /app/zk/out
ENV ONCE=1 LOG_STDOUT=1 HOME=/tmp NODE_ENV=production
USER node
CMD ["node", "--max-old-space-size=1800", "zk/prover.js"]
