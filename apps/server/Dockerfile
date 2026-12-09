# Stage 1: Build & compile TypeScript (workspace-scoped, excludes apps/mobile & apps/client)
FROM node:22-alpine AS builder

WORKDIR /app

# Install native build tools for argon2
RUN apk add --no-cache python3 make g++

# Copy workspace package manifests (scoped to shared-types & server only)
COPY package*.json tsconfig.base.json ./
COPY packages/shared-types/package*.json ./packages/shared-types/
COPY apps/server/package*.json ./apps/server/

# Install dependencies strictly for shared-types & server
RUN npm ci --workspace=@chronosai/shared-types --workspace=@chronosai/server --include-workspace-root

# Copy source trees
COPY packages/shared-types ./packages/shared-types
COPY apps/server ./apps/server

# Compile shared-types and server
RUN npm run build --workspace=@chronosai/shared-types && \
    npm run build --workspace=@chronosai/server

# Stage 2: Production Runner
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# Install curl for container health check
RUN apk add --no-cache curl

# Create non-root user and group
RUN addgroup -S -g 1001 chronos && adduser -S -u 1001 -G chronos chronos

# Copy workspace manifests strictly for shared-types & server
COPY package*.json ./
COPY packages/shared-types/package*.json ./packages/shared-types/
COPY apps/server/package*.json ./apps/server/

# Install only production dependencies for server & shared-types (<350 MB image)
RUN apk add --no-cache python3 make g++ && \
    npm ci --workspace=@chronosai/shared-types --workspace=@chronosai/server --include-workspace-root --omit=dev && \
    apk del python3 make g++ && \
    npm cache clean --force && \
    rm -rf /root/.npm /tmp/*

# Copy compiled code from builder
COPY --from=builder --chown=chronos:chronos /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=builder --chown=chronos:chronos /app/apps/server/dist ./apps/server/dist

# Ensure private upload directories exist and are writable by non-root user
RUN mkdir -p /app/private_uploads/imports /app/private_uploads/leaves && chown -R chronos:chronos /app/private_uploads

# Switch to non-root user
USER chronos

EXPOSE 5000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:5000/health || exit 1

CMD ["node", "apps/server/dist/index.js"]
