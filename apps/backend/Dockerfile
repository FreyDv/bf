# ADR-027: context is the monorepo root (`docker build -f apps/backend/Dockerfile .`); one image for every
# backend entry point, the process is chosen by the command in the Helm values (ADR-008).
# The tag matches .nvmrc; the digest is what pins it. `pnpm image:pins bump` refreshes the digest after the 7-day
# cooldown (ADR-005, ADR-076); `pnpm image:pins check` in CI keeps the tag equal to .nvmrc.
FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS base
WORKDIR /repo
# Tool versions come from package.json so that they have one home (R4). Node 26 does not bundle corepack, so the
# script installs pnpm and checks the hash pinned in `packageManager` (CI-3, ADR-072).
COPY package.json scripts/install-pnpm.ts ./
RUN node install-pnpm.ts \
 && npm install --global "turbo@$(node -p "require('./package.json').devDependencies.turbo")"

FROM base AS prune
COPY . .
RUN turbo prune @bf/backend --docker

FROM base AS build
# Dependencies first: this layer is rebuilt only when a package.json or the lockfile changes.
COPY --from=prune /repo/out/json/ ./
COPY --from=prune /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# `deploy` leaves the package with its production dependencies only.
RUN pnpm turbo run build --filter=@bf/backend \
 && pnpm --filter=@bf/backend deploy --prod /prod/backend

FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /prod/backend/package.json ./package.json
COPY --from=build --chown=node:node /prod/backend/node_modules ./node_modules
COPY --from=build --chown=node:node /prod/backend/dist ./dist
# The code the migration Job runs with node directly, no build step (ADR-094 item 1): Node 26 strips the types. The
# bootstrap SQL sits next to scripts/, where the script looks for it; the migrations join it with CDC-1 PR2.
COPY --from=build --chown=node:node /repo/apps/backend/scripts ./scripts
COPY --from=prune --chown=node:node /repo/database/bootstrap ./database/bootstrap
USER node
# `node` directly, not `pnpm start`: SIGTERM must reach the process (ADR-027). No HEALTHCHECK: probes are in the chart (ADR-019).
CMD ["node", "dist/main.js"]
