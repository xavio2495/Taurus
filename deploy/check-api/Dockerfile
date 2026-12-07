# Paid check API for Taurus testnet launches. Build context: the repository root.
# FACILITATOR_KEY comes from the environment at run time. Run at most one instance: settlements share its nonce.
FROM node:24-slim
WORKDIR /app
COPY circuits/ circuits/
COPY contracts/deployments/ contracts/deployments/
COPY deploy/check-api/package.json deploy/check-api/
RUN cd deploy/check-api && npm install --omit=dev --no-audit --no-fund
COPY deploy/check-api/*.js deploy/check-api/
ENV NODE_ENV=production
USER node
CMD ["node", "--dns-result-order=ipv4first", "deploy/check-api/server.js"]
