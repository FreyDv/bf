# ADR-025: context is the monorepo root (`docker build -f apps/malbe/Dockerfile .`); one image for every
# backend entry point, the process is chosen by the command in the Helm values (ADR-008).
# The tag matches .nvmrc; the digest is what pins it. `pnpm image:pins bump` refreshes the digest after the 7-day
# cooldown (ADR-006, ADR-025); `pnpm image:pins check` in CI keeps the tag equal to .nvmrc.
FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS base
WORKDIR /repo
# Tool versions come from package.json so that they have one home (R4). Node 26 does not bundle corepack, so the
# script installs pnpm and checks the hash pinned in `packageManager` (CI-3, ADR-006).
COPY package.json scripts/install-pnpm.ts ./
RUN node install-pnpm.ts \
 && npm install --global "turbo@$(node -p "require('./package.json').devDependencies.turbo")"

FROM base AS prune
COPY . .
RUN turbo prune @bf/malbe --docker

FROM base AS build
# Dependencies first: this layer is rebuilt only when a package.json or the lockfile changes.
COPY --from=prune /repo/out/json/ ./
COPY --from=prune /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ ./
# `deploy` leaves the package with its production dependencies only.
RUN pnpm turbo run build --filter=@bf/malbe \
 && pnpm --filter=@bf/malbe deploy --prod /prod/malbe

FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /prod/malbe/package.json ./package.json
COPY --from=build --chown=node:node /prod/malbe/node_modules ./node_modules
COPY --from=build --chown=node:node /prod/malbe/dist ./dist
# What the migration Job runs (ADR-019 items 14-17, 20, 21): scripts/migrate.ts with node directly, no build step (Node 26
# strips the types), and this backend's migrations. It calls the runner of @bf/migrate, which `deploy` put in
# node_modules built, with the platform migrations it applies first.
COPY --from=build --chown=node:node /repo/apps/malbe/scripts ./scripts
COPY --from=build --chown=node:node /repo/apps/malbe/migrations ./migrations
USER node
# `node` directly, not `pnpm start`: SIGTERM must reach the process (ADR-025). No HEALTHCHECK: probes are in the chart (ADR-026).
CMD ["node", "dist/main.js"]
