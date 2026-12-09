# Requirements on the consuming project:
# - package.json has a "build" script that compiles TypeScript into dist/ (for example "tsc -p .")
# - entrypoint.sh starts the compiled app with "exec node dist/main.js" (not "yarn start")
# - tsx, typescript and other build tools are devDependencies; they are not installed in the runner
# - the app runs as the non-root "node" user (uid 1000), so mounted paths such as /data must be writable by uid 1000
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

# hadolint ignore=DL3066
USER node

ENTRYPOINT [ "/app/entrypoint.sh" ]
