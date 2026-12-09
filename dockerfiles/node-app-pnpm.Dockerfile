# Requirements on the consuming project:
# - package.json has a "build" script that compiles TypeScript into dist/ (for example "tsc -p .")
# - entrypoint.sh starts the compiled app with "exec node dist/main.js" (not "pnpm start")
# - tsx, typescript and other build tools are devDependencies; they are not installed in the runner
# - the app runs as the non-root "node" user (uid 1000), so mounted paths such as /data must be writable by uid 1000
FROM ghcr.io/pnpm/pnpm:12.26.0-alpine AS pnpm

FROM node:26-alpine AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PATH"

COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm

WORKDIR /app

COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./

FROM base AS prod-deps

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --prod && \
  pnpm install --prod --frozen-lockfile --offline

FROM base AS builder

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch

COPY tsconfig.json ./
COPY src src

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --offline && \
  pnpm run build

FROM node:26-alpine AS runner

# hadolint ignore=DL3018
RUN apk update && \
  apk upgrade && \
  apk add --update --no-cache tzdata && \
  cp /usr/share/zoneinfo/Asia/Tokyo /etc/localtime && \
  echo "Asia/Tokyo" > /etc/timezone && \
  apk del tzdata

WORKDIR /app

COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --chmod=755 entrypoint.sh ./

ENV NODE_ENV=production

# hadolint ignore=DL3066
USER node

ENTRYPOINT [ "/app/entrypoint.sh" ]
