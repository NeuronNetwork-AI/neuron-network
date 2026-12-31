# The wallet check-up's server (apps/checkup/server.ts): reads Solana addresses on mainnet for the
# page at /checkup/, through Helius. Its own small service, kept apart from the story's; the
# site's Caddy passes it /checkup/scan, /permissions, /blockhash and /health.
# Built by Railway from the repo root (service variable
# RAILWAY_DOCKERFILE_PATH=deploy/checkup/Dockerfile). Needs HELIUS_API_KEY as a service
# variable. It uses Node's own modules only, so there's nothing to install.
FROM node:22-bookworm-slim
WORKDIR /app
COPY apps/site/checkup/detect.js apps/site/checkup/fix.js site/checkup/
COPY apps/api/http/allowance.ts apps/api/http/client.ts apps/api/http/index.ts apps/api/http/pass.ts apps/api/http/requests.ts api/http/
COPY apps/checkup/server.ts apps/checkup/package.json checkup/
# The server's old name still starts it, for a start command set in Railway.
RUN ln -s server.ts checkup/server.cjs
USER node
CMD ["node", "checkup/server.ts"]
