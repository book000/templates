# Requirements on the consuming project (this image runs a bundle, not dist/):
# - package.json has a "package" script that compiles and bundles the app into output/index.js (for example with ncc)
# - package.json has a "start" script that only runs the already-built bundle ("node output/index.js")
# - package.json has a "dev" script as the only place that runs TypeScript directly (for example "tsx watch ./src/main.ts")
# - no "prestart" script that builds: building stays an explicit step, so a stale or missing output/ fails loudly
# - no entrypoint.sh is needed: the image runs "node index.js" directly
FROM node:26-alpine AS builder

RUN npm install -g yarn@1.22.22

WORKDIR /app

COPY package.json .
COPY yarn.lock .

RUN echo network-timeout 600000 > .yarnrc && \
  yarn install --frozen-lockfile && \
  yarn cache clean

COPY src src
COPY tsconfig.json .

RUN yarn package

FROM node:26-alpine AS runner

# hadolint ignore=DL3018
RUN apk update && \
  apk upgrade && \
  apk add --update --no-cache tzdata && \
  cp /usr/share/zoneinfo/Asia/Tokyo /etc/localtime && \
  echo "Asia/Tokyo" > /etc/timezone && \
  apk del tzdata

WORKDIR /app

COPY --from=builder /app/output .

ENV NODE_ENV=production

VOLUME [ "/data" ]

ENTRYPOINT [ "node", "index.js" ]