FROM node:22-bookworm-slim AS pages
WORKDIR /repo
COPY apps/web/package.json apps/web/package-lock.json apps/web/
RUN npm --prefix apps/web ci --no-audit --no-fund
COPY packages/sdk/idl/ packages/sdk/idl/
COPY packages/private-question/ packages/private-question/
COPY apps/site/ apps/site/
COPY apps/web/ apps/web/
RUN npm --prefix apps/web run build

FROM caddy:2.10-alpine
COPY apps/site/deploy/Caddyfile /etc/caddy/Caddyfile
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=pages /repo/apps/web/dist/ /srv/
RUN rm -r /srv/deploy
