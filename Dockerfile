FROM node:22.24.0-alpine3.25@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Install from the production lock directly, just as the prebuilt archives do.
# Pruning a development tree can retain optional build-time peer dependencies.
FROM base AS production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN mkdir -p public && npm run build && rm -rf .next/cache

# The application, worker, migration and SMTP commands invoke Node directly.
# Keep package installation in the build stage and pin both multi-architecture indexes.
FROM node:22.24.0-alpine3.25@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-v* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Reported by /api/health so an installation can be matched to the exact release commit.
ARG OWNVERO_CRM_COMMIT=
ENV OWNVERO_CRM_COMMIT=$OWNVERO_CRM_COMMIT
COPY --chown=node:node --from=build /app/package.json /app/package-lock.json ./
COPY --chown=node:node --from=production /app/node_modules ./node_modules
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
