# Requirements on the consuming project:
# - package.json has a "build" script that only compiles TypeScript into dist/ (for example "tsc -p ."); the Dockerfile runs it in the builder stage
# - package.json has a "start" script that only runs the already-built output (for example "node dist/main.js"); it must not need a devDependency
# - package.json has a "dev" script as the only place that runs TypeScript directly (for example "tsx watch ./src/main.ts")
# - no "prestart" script that builds: building stays an explicit step, so a stale or missing dist/ fails loudly
# - entrypoint.sh starts the compiled app with "exec node dist/main.js", not "pnpm start", so no package manager sits between PID 1 and the app and signals propagate
# - the compiled path in "start" and entrypoint.sh must match what tsconfig emits: without "rootDir", tsc keeps the common root of all inputs, so when every input is under src/, src/main.ts becomes dist/main.js; with "rootDir": ".", it becomes dist/src/main.js
# - tsx, typescript and other build tools are devDependencies; they are not installed in the runner
FROM ghcr.io/pnpm/pnpm:12.26.0-alpine AS pnpm

FROM zenika/alpine-chrome:with-puppeteer AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PATH"

# hadolint ignore=DL3002,DL3066
USER root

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

FROM zenika/alpine-chrome:with-puppeteer AS runner

# hadolint ignore=DL3002,DL3066
USER root

# hadolint ignore=DL3018
RUN apk upgrade --no-cache --available && \
  apk update && \
  apk add --update --no-cache tzdata && \
  cp /usr/share/zoneinfo/Asia/Tokyo /etc/localtime && \
  echo "Asia/Tokyo" > /etc/timezone && \
  apk del tzdata

WORKDIR /app

COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --chmod=755 entrypoint.sh ./

ENV TZ=Asia/Tokyo
ENV NODE_ENV=production
ENV CONFIG_PATH=/data/config.json
ENV CHROMIUM_PATH=/usr/bin/chromium-browser
ENV LOG_DIR=/data/logs/
ENV USER_DATA_BASE=/data/userdata

ENTRYPOINT ["tini", "--"]
CMD ["/app/entrypoint.sh"]
