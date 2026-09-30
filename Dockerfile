# syntax=docker/dockerfile:1

FROM node:20-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev



FROM node:20-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
        libtinfo6 libgmp10 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --home-dir /home/gtweb --shell /usr/sbin/nologin gtweb

COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY server.js database.js session-store.js util.js manage.js ./
COPY public ./public

COPY bin/gt-client /usr/local/bin/gt-client
RUN chmod +x /usr/local/bin/gt-client

ENV NODE_ENV=production \
    PORT=42080 \
    DB_PATH=/data/data.db \
    GT_BINARY=/usr/local/bin/gt-client \
    GT_PORT=42069

RUN mkdir -p /data && chown -R gtweb:gtweb /data /app

USER gtweb
EXPOSE 3000
VOLUME ["/data"]

CMD ["node", "server.js"]
