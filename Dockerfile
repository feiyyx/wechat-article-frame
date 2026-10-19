ARG NODE_IMAGE=node:20.20.2-bookworm-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0

FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY frontend/package.json ./frontend/package.json
COPY backend/package.json ./backend/package.json
COPY scripts/check-environment.mjs ./scripts/check-environment.mjs
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY tsconfig.base.json ./
COPY scripts ./scripts
COPY frontend ./frontend
COPY backend ./backend
RUN npm run build

FROM ${NODE_IMAGE} AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY frontend/package.json ./frontend/package.json
COPY backend/package.json ./backend/package.json
COPY scripts/check-environment.mjs ./scripts/check-environment.mjs
RUN npm ci --omit=dev --workspace backend --no-audit --no-fund && npm cache clean --force && mkdir -p backend/node_modules

# The shared lockfile marks TypeScript as a frontend optional peer; the compiled backend never loads it.
RUN rm -rf node_modules/typescript node_modules/.bin/tsc node_modules/.bin/tsserver

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    EGG_SERVER_ENV=prod \
    HOST=0.0.0.0 \
    PORT=7001 \
    DATA_DIR=/app/data \
    EGG_APP_CLOSE_TIMEOUT=4000 \
    EGG_AGENT_CLOSE_TIMEOUT=4000
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/backend/node_modules ./backend/node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/backend/dist/package.json ./backend/package.json
COPY --from=build /app/frontend/dist ./frontend/dist
COPY backend/scripts/run.cjs backend/scripts/healthcheck.cjs backend/scripts/data-directory.cjs ./backend/scripts/
RUN mkdir -p /app/data && chown node:node /app/data
USER node
VOLUME ["/app/data"]
EXPOSE 7001
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 CMD ["node", "backend/scripts/healthcheck.cjs"]
STOPSIGNAL SIGTERM
CMD ["node", "backend/scripts/run.cjs", "start"]
