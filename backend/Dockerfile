# Production image for the NestJS API (includes the D-auth library).
# Build from the repository root:
#   docker build -t axumia-backend -f backend/Dockerfile .
#   docker build -t axumia-backend-migrate --target migrator -f backend/Dockerfile .

# ── Build stage ──────────────────────────────────────────────────────────────
FROM node:26-alpine AS builder
WORKDIR /usr/src/app

# Install dependencies from the lock files so builds are reproducible.
COPY D-auth/package.json D-auth/package-lock.json ./D-auth/
RUN cd D-auth && npm ci --omit=dev --no-audit --no-fund

COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --no-audit --no-fund

COPY D-auth ./D-auth
COPY backend ./backend

WORKDIR /usr/src/app/backend
RUN npx prisma generate
ENV NODE_OPTIONS="--max-old-space-size=4096"
RUN npm run build

# ── Migration stage: runs `prisma migrate deploy` once per release ───────────
# Kept separate so the runtime image carries no schema-changing tooling.
FROM builder AS migrator
ENV NODE_ENV=production
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ── Prune dev dependencies for the runtime image ─────────────────────────────
FROM builder AS pruned
RUN npm prune --omit=dev

# ── Runtime stage ─────────────────────────────────────────────────────────────
FROM node:26-alpine AS runner
ENV NODE_ENV=production
# The API runs with node alone; npm, npx and corepack only add attack surface (and their own
# bundled dependencies show up in image scans).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
# ffmpeg turns uploaded lesson videos into HLS in several qualities (checklist part 17)
RUN apk add --no-cache ffmpeg
WORKDIR /usr/src/app

COPY --from=pruned --chown=node:node /usr/src/app/D-auth ./D-auth
COPY --from=pruned --chown=node:node /usr/src/app/backend/package.json ./backend/package.json
COPY --from=pruned --chown=node:node /usr/src/app/backend/node_modules ./backend/node_modules
COPY --from=pruned --chown=node:node /usr/src/app/backend/dist ./backend/dist
COPY --from=pruned --chown=node:node /usr/src/app/backend/prisma ./backend/prisma

WORKDIR /usr/src/app/backend
USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health/live || exit 1

CMD ["node", "dist/main.js"]
