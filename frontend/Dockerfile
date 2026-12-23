# Stage 1: Build the React app using Node 26
FROM node:26-alpine AS builder

WORKDIR /app

# Install dependencies first — this layer is cached unless package*.json changes.
COPY package*.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund

# All environment-specific config (CSS issuer and client ID) is injected at
# runtime via config.js — nothing is baked into the build.
COPY . .
RUN npm run build

# Stage 1b: Vite dev server with hot-module reloading. Used only by
# docker-compose.override.yml for local development. At runtime the host source
# tree is bind-mounted over /app and an anonymous volume preserves this image's
# node_modules; file watching uses polling (VITE_USE_POLLING=true) so edits made
# on the host are detected inside the container across the Docker boundary.
FROM node:26-alpine AS dev
WORKDIR /app
COPY package*.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund
EXPOSE 3000
CMD ["npm", "run", "start"]

# The official 2.11.9 binary predates these security patches. Keep its standard
# modules and rebuild with patched dependencies until the upstream patch ships:
# https://github.com/caddyserver/caddy/issues/8554
# Versions are literal so Renovate can update them; keep Caddy's in step with the runtime stage.
FROM golang:1.27.5-alpine AS caddy-builder
WORKDIR /build
RUN go mod init csp-caddy-runtime && \
    go get github.com/caddyserver/caddy/v2/cmd/caddy@v2.11.9 \
        golang.org/x/net@v0.65.0 github.com/klauspost/compress@v1.21.0 \
        github.com/smallstep/certificates@v0.31.0 && \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /caddy \
        github.com/caddyserver/caddy/v2/cmd/caddy

# Stage 2: Serve static files with Caddy
FROM caddy:2.11.9-alpine AS runtime
COPY --from=caddy-builder /caddy /usr/bin/caddy

# The rebuilt binary has no file capabilities; port 3000 needs none under the
# restricted OpenShift SCC. Refresh OS packages as well as the Go executable.
RUN apk upgrade --no-cache && \
    addgroup -S caddy && adduser -S -G caddy caddy && \
    chown caddy:caddy /data /config

COPY --from=builder --chown=caddy:caddy /app/build /usr/share/caddy
COPY --chown=caddy:caddy Caddyfile /etc/caddy/Caddyfile

USER caddy

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --spider http://localhost:3000/ || exit 1

EXPOSE 3000

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
