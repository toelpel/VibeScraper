# syntax=docker/dockerfile:1.7

FROM node:26-alpine AS base
# Corepack ist ab Node 25 nicht mehr Teil der Node-Distribution (auch nicht im
# offiziellen Image). Wir installieren es nach, damit `pnpm` weiterhin der
# `packageManager`-Pin aus package.json folgt und die Version nur dort lebt.
RUN npm install -g corepack && corepack enable
WORKDIR /repo

# --- build (deps + tsc + pnpm deploy) ---
FROM base AS build
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @vibescraper/shared build && \
    pnpm --filter @vibescraper/api build

# `pnpm deploy` flattens the api workspace + transitive prod deps (incl.
# @vibescraper/shared, no longer a symlink) into /deploy/api so the runtime
# image needs no pnpm install. Then drop the SQL migrations next to the
# compiled auto-migrate.js where it expects them at runtime.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter @vibescraper/api deploy --prod --legacy /deploy/api && \
    cp -r apps/api/src/db/migrations /deploy/api/dist/db/migrations

# --- runtime ---
FROM node:26-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /deploy/api/package.json ./package.json
COPY --from=build /deploy/api/node_modules ./node_modules
COPY --from=build /deploy/api/dist ./dist
EXPOSE 3000
CMD ["node", "dist/index.js"]
