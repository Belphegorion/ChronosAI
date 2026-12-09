# Stage 1: Build Vite React Client
FROM node:22-alpine AS builder

WORKDIR /app

# Copy monorepo configuration and manifests
COPY package*.json tsconfig.base.json ./
COPY packages/shared-types/package*.json ./packages/shared-types/
COPY apps/client/package*.json ./apps/client/
COPY apps/server/package*.json ./apps/server/
COPY apps/mobile/package*.json ./apps/mobile/

# Install dependencies (including Linux musl optional native packages omitted by Win32-generated lockfile)
RUN npm ci && \
    ARCH_SUFFIX="$( [ "$(uname -m)" = "aarch64" ] && echo "arm64-musl" || echo "x64-musl" )" && \
    npm install --no-save --no-package-lock \
      "lightningcss-linux-${ARCH_SUFFIX}@1.33.0" \
      "@tailwindcss/oxide-linux-${ARCH_SUFFIX}@4.3.5"

# Copy source trees
COPY packages/shared-types ./packages/shared-types
COPY apps/client ./apps/client

# Compile shared-types and client Vite bundle
RUN npm run build --workspace=@chronosai/shared-types
RUN npm run build --workspace=@chronosai/client

# Stage 2: Production Nginx Runner
FROM nginx:alpine AS runner

# Copy built SPA bundle to nginx static directory
COPY --from=builder /app/apps/client/dist /usr/share/nginx/html

# Copy production nginx configuration
COPY apps/client/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://localhost/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
