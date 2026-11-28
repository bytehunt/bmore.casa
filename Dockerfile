FROM oven/bun:1.4.2 AS build
WORKDIR /app
COPY web/package.json web/bun.lock ./
COPY web/scripts ./scripts
RUN bun install --frozen-lockfile
COPY web/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/out /srv
EXPOSE 80
