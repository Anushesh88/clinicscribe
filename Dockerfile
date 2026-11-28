# ClinicScribe: one image that builds the web app and serves it plus the API on port 3000.
# Usage: docker compose up --build   (no env vars or keys needed)
FROM node:24-slim

WORKDIR /app

# 1) Install dependencies first so this layer is cached when only source changes.
#    npm workspaces need every workspace package.json present for `npm ci`.
COPY package.json package-lock.json ./
COPY shared/package.json shared/package.json
COPY web/package.json web/package.json
COPY server/package.json server/package.json
RUN npm ci --no-audit --no-fund

# 2) Copy the source and build the web app into web/dist.
COPY . .
RUN npm run build

# 3) Runtime. The server runs TypeScript directly (Node type stripping, no build step)
#    and stores SQLite data in /app/data (a named volume in docker-compose.yml).
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health', { headers: { 'x-clinicscribe-healthcheck': '1' } }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
