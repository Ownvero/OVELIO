FROM node:22.22.2-bookworm-slim@sha256:9f6d5975c7dca860947d3915877f85607946403fc55349f39b4bc3688448bb6e AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN mkdir -p public && npm run build && rm -rf .next/cache && npm prune --omit=dev --no-audit --no-fund

# The application, worker, migration and SMTP commands invoke Node directly.
# Keep package installation in the build stage and pin both multi-architecture indexes.
FROM node:22.24.0-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Reported by /api/health so an installation can be matched to the exact release commit.
ARG OWNVERO_CRM_COMMIT=
ENV OWNVERO_CRM_COMMIT=$OWNVERO_CRM_COMMIT
COPY --chown=node:node --from=build /app/package.json /app/package-lock.json ./
COPY --chown=node:node --from=build /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/.next ./.next
COPY --chown=node:node --from=build /app/next.config.ts ./
COPY --chown=node:node --from=build /app/public ./public
COPY --chown=node:node --from=build /app/deploy ./deploy
COPY --chown=node:node --from=build /app/scripts ./scripts
COPY --chown=node:node --from=build /app/migrations ./migrations
COPY --chown=node:node --from=build /app/src ./src
COPY --chown=node:node --from=build /app/tsconfig.json ./
COPY --chown=node:node NOTICE.md ./NOTICE.md
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]
