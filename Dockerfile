# syntax=docker/dockerfile:1.7

ARG NODE_VERSION=24-alpine3.25

# ---------- Stage 1: production dependencies only ----------
FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --omit=dev: jest, eslint, babel... never reach the final image.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev \
 && npm cache clean --force

# ---------- Stage 2: runtime ----------
FROM node:${NODE_VERSION} AS runtime

ARG APP_VERSION=dev
ARG VCS_REF=unknown
LABEL org.opencontainers.image.title="demo-devops-nodejs" \
      org.opencontainers.image.description="Users API - Devsu DevOps technical test" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.licenses="UNLICENSED"

# tini as PID 1: forwards SIGTERM to node and reaps zombie processes.
# apk upgrade picks up OS security fixes published after the base image.
RUN apk upgrade --no-cache && apk add --no-cache tini

ENV NODE_ENV=production \
    PORT=8000 \
    DATABASE_DIALECT=sqlite \
    DATABASE_NAME=/app/data/dev.sqlite \
    APP_VERSION=${APP_VERSION}

WORKDIR /app

# Files are owned by root and read-only for the app user; only /app/data
# (the SQLite file when no external DB is used) is writable.
COPY --from=deps /app/node_modules ./node_modules
COPY package.json app.js index.js healthcheck.js ./
COPY shared ./shared
COPY users ./users
RUN mkdir -p /app/data && chown node:node /app/data \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
           /usr/local/lib/node_modules/corepack /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*

# Non-root user (uid 1000) that ships with the official node image.
USER node

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
    CMD ["node", "healthcheck.js"]

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "index.js"]
