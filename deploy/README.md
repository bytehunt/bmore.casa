# Deployment

The atlas exports static files to `web/out`. No notebooks, API keys, Python processes, database, or running Next.js server are needed.

## Vercel

1. Import the repository into Vercel.
2. Keep Root Directory set to `.` (repository root).
3. Use the included root `vercel.json`; it sets the framework to Other, installs in `web`, runs the Next.js static build, and publishes `web/out`.
4. Deploy. Optionally set `SITE_URL` to your production origin before building to customize canonical and social-card URLs.

For CLI deployment, authenticate Vercel and run `vercel --prod` from the repository root. This repository does not include Vercel credentials or a pre-linked project.

## VPS with Docker and an existing Caddy proxy

Requirements: Docker Engine with Compose, an existing Caddy installation for HTTPS, and DNS pointing your domain to the VPS.

```sh
# Run from the repository root.
docker compose up -d --build
curl -I http://127.0.0.1:3003
```

The multi-stage image builds with Bun and serves only static output using Caddy. Compose binds port 3003 to loopback. It does not expose another public HTTP listener.

Add `deploy/bmore.casa.caddy` to the Caddy configuration you already use, changing `bmore.casa` if necessary. Validate and reload your main config:

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy obtains HTTPS certificates for the configured domain. Ports 80 and 443 must reach that Caddy installation. Confirm the public page and `/data/summary.json` load. No `/notebook` proxy or Python service remains in the supplied configuration; stop any old notebook service you previously installed separately.

For updates, pull the new source and run `docker compose up -d --build` again.

## VPS without Docker

Build using Node.js 22+ and Bun 1.4.2:

```sh
cd web
bun install --frozen-lockfile
bun run build
```

Copy the **contents** of `web/out/` to `/srv/bmore.casa/`, then serve that directory from Caddy:

```caddyfile
bmore.casa {
    root * /srv/bmore.casa
    encode zstd gzip
    file_server
    @images path /opengraph-image /apple-icon
    header @images Content-Type image/png
    @immutable path /_next/static/*
    header @immutable Cache-Control "public, max-age=31536000, immutable"
    @data path /data/*
    header @data Cache-Control "public, max-age=0, must-revalidate"
}
```

The Caddy user must have read access to that directory. Change the domain and validate/reload as above. `bun run start` is also available for a local production preview, but is unnecessary when Caddy serves the files itself.

References: [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports), [Vercel build settings](https://vercel.com/docs/builds/configure-a-build).
