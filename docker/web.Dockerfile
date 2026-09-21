# syntax=docker/dockerfile:1.7

FROM node:26-alpine AS base
# Corepack ist ab Node 25 nicht mehr Teil der Node-Distribution (auch nicht im
# offiziellen Image). Wir installieren es nach, damit `pnpm` weiterhin der
# `packageManager`-Pin aus package.json folgt und die Version nur dort lebt.
RUN npm install -g corepack && corepack enable
WORKDIR /repo

FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @vibescraper/shared build && \
    pnpm --filter @vibescraper/web build

FROM nginx:1.31-alpine AS runtime
COPY docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80
