# syntax=docker/dockerfile:1.7

# ── Stage 1: Build & Prisma Client Generation ──────────────────────────────
FROM node:22-slim AS builder
WORKDIR /app

# OpenSSL is required by Prisma during generation and runtime
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
COPY prisma ./prisma/

RUN npm ci

COPY . .

# Generate Prisma Client for debian-openssl-3.0.x & build React Router app
RUN npx prisma generate && npm run build

# Strip devDependencies before copying into the production layer
RUN npm prune --omit=dev

# ── Stage 2: Minimal Non-Root Production Runtime ───────────────────────────
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs appuser

# Copy only production artifacts, pruned node_modules, and prisma schema (for migrate job)
COPY --from=builder --chown=appuser:nodejs /app/package.json ./package.json
COPY --from=builder --chown=appuser:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:nodejs /app/build ./build
COPY --from=builder --chown=appuser:nodejs /app/public ./public
COPY --from=builder --chown=appuser:nodejs /app/prisma ./prisma
COPY --from=builder --chown=appuser:nodejs /app/server.mjs ./server.mjs

USER appuser

EXPOSE 8080

# Use exec form so Node receives SIGTERM directly from Cloud Run for graceful shutdown
CMD ["node", "server.mjs"]
