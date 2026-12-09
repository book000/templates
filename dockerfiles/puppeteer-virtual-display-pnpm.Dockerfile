# Requirements on the consuming project:
# - package.json has a "build" script that compiles TypeScript into dist/ (for example "tsc -p .")
# - entrypoint.sh starts the compiled app with "node dist/main.js" (not "pnpm start"); it cannot "exec" if it cleans up Xvfb and x11vnc afterwards
# - tsx, typescript and other build tools are devDependencies; they are not installed in the runner
# - the app runs as the non-root "chrome" user (uid 1000) of the base image, so mounted paths such as /data must be writable by uid 1000
# - application files are read-only for the runtime user; write only under mounted paths or /tmp
FROM ghcr.io/pnpm/pnpm:12.26.0-alpine AS pnpm

FROM zenika/alpine-chrome:with-puppeteer-xvfb AS base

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

FROM zenika/alpine-chrome:with-puppeteer-xvfb AS runner

# hadolint ignore=DL3002,DL3066
USER root

# hadolint ignore=DL3018
RUN apk upgrade --no-cache --available && \
  apk update && \
  apk add --update --no-cache tzdata x11vnc && \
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

# hadolint ignore=DL3066
USER chrome

ENTRYPOINT ["tini", "--"]
CMD ["/app/entrypoint.sh"]
