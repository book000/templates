# Requirements on the consuming project:
# - package.json has a "build" script that only compiles TypeScript into dist/ (for example "tsc -p ."); the Dockerfile runs it in the builder stage
# - package.json has a "start" script that only runs the already-built output (for example "node dist/main.js"); it must not need a devDependency
# - package.json has a "dev" script as the only place that runs TypeScript directly (for example "tsx watch ./src/main.ts")
# - no "prestart" script that builds: building stays an explicit step, so a stale or missing dist/ fails loudly
# - entrypoint.sh starts the compiled app with "exec node dist/main.js", not "yarn start", so no package manager sits between PID 1 and the app and signals propagate
# - the compiled path in "start" and entrypoint.sh must match what tsconfig emits: without "rootDir", tsc keeps the common root of all inputs, so when every input is under src/, src/main.ts becomes dist/main.js; with "rootDir": ".", it becomes dist/src/main.js
# - tsx, typescript and other build tools are devDependencies; they are not installed in the runner
FROM node:26-alpine AS base

RUN npm install -g yarn@1.22.22

WORKDIR /app

COPY package.json yarn.lock ./

RUN echo network-timeout 600000 > .yarnrc

FROM base AS prod-deps

RUN yarn install --frozen-lockfile --production && \
  yarn cache clean

FROM base AS builder

RUN yarn install --frozen-lockfile && \
  yarn cache clean

COPY tsconfig.json ./
COPY src src

RUN yarn build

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

ENTRYPOINT [ "/app/entrypoint.sh" ]
