# bmore.casa

An interactive atlas of Baltimore’s housing records. Explore 279 neighborhoods through a 3D density map, searchable individual records, neighborhood comparisons, annual charts, and downloadable data.

Built with Next.js, TypeScript, MapLibre GL, and deck.gl. The production build is a **static website**: no Python, notebooks, API keys, database, or application server required.

## Run locally

Requires Node.js 24 and Bun 1.4.2.

```sh
cd web
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:3000. To verify the production export:

```sh
bun run typecheck
bun test
bun run build
bun run start
```

`start` serves `web/out` on `127.0.0.1:3000`. `HOST` and `PORT` override these preview defaults. The exported files can also be served directly by any static web server.

## Deploy on Vercel

Import this repository into Vercel. **Root Directory can be `web` (recommended) or the repository root (`.`)**. Each directory has its own `vercel.json` with commands and an output path relative to that directory. The framework setting is intentionally **Other** because this is a static export.

| Root Directory | Install command | Build command | Output directory |
|---|---|---|---|
| `web` | `bun install --frozen-lockfile` | `bun run build` | `out` |
| `.` | `cd web && bun install --frozen-lockfile` | `cd web && bun run build` | `web/out` |

Use the included configuration instead of copying commands between the two roots. If an existing project has command overrides, clear them so the matching `vercel.json` takes effect. The app pins Node.js to `24.x`.

No environment variables are required. Set the optional build variable `SITE_URL` to your production origin if you want canonical and social-card URLs to use a domain other than `https://bmore.casa`.

You can also run `vercel --prod` from either directory after authenticating the Vercel CLI; link it to a project using the corresponding root.

## Host on a VPS

From the repository root:

```sh
docker compose up -d --build
```

This serves the static atlas at `http://127.0.0.1:3003`. Add the site block in [`deploy/bmore.casa.caddy`](deploy/bmore.casa.caddy) to your existing Caddy configuration for HTTPS. Set the domain to your own and point its DNS at the VPS.

Alternatively, build locally and copy `web/out/` to a static directory on your server. See [`deploy/README.md`](deploy/README.md) for both paths.

## Exploring the atlas

- **Layer cards** toggle open notices, rehab permits, demolitions, and building permits on the map.
- **3D density / Records** switches between spatial count columns and individual clickable records.
- **Search** finds neighborhoods and addresses. Individual building permits load when that layer and a neighborhood are selected.
- **Neighborhood spotlight** ranks areas by counts or records per 1,000 parcels. Comparison shows two areas on matched scales.
- **Timeline** filters counts, map records, rankings, comparisons, annual bars, and CSV exports. Playback reveals successive years. Clicking an annual bar filters to that year.
- **Export data** downloads one CSV row per neighborhood, with four separate record counts, the year range, parcel counts, and snapshot timestamp.
- **Behind the data** explains source definitions and limitations. It links to the city’s original layers.

The keyless street basemap uses OpenFreeMap. If the style cannot be loaded, the map falls back to local neighborhood boundaries. `?basemap=off` forces that fallback. A WebGL-capable browser is needed for the 3D map; the charts and neighborhood controls remain usable without it.

## Data and interpretation

The checked-in `web/public/data/` directory is a fixed **September 19, 2026** snapshot, not a live feed. It includes the map geometry, yearly aggregates, three citywide point datasets, and building permits split by neighborhood.

| Source | Records after cleaning | Dates covered |
|---|---:|---|
| Open vacant building notices | 11,550 | 2004–2026 |
| Rehab permits on vacant buildings | 12,863 | 2015–2026 |
| Completed city demolitions | 4,274 | 2011–2026 |
| Building permits | 292,806 | 2019–2026 |

Sources: [Baltimore DHCD open datasets](https://baltegis.baltimorecity.gov/mapping/rest/services/Housing/DHCD_Open_Baltimore_Datasets/FeatureServer), [Neighborhood Statistical Areas](https://geodata.baltimorecity.gov/egis/rest/services/CityView/Neighborhoods/FeatureServer/0), and [Real Property](https://geodata.baltimorecity.gov/egis/rest/services/CityView/Realproperty_OB/FeatureServer/0). Full source URLs, fields, download timestamps, and cleaning counts are in `summary.json`.

Open notices are grouped by issue year, not historical vacancy. Rehab records are permits, not confirmation of completed work. Rehab permits can also occur in the building-permit dataset: the layers overlap, so combined map columns are not unique building counts. Distinct parcels cannot be added across years. 2026 is partial. The permit system changed in early 2025, which affects year-to-year comparisons.

The notebook, Python processing environment, submission archives, AI/video endpoints, and photorealistic tile proxy have been removed. Existing visualization data is retained. A new snapshot must be prepared separately using the same JSON schema and validated with `bun test` before replacing the bundled data.

## Project layout

```text
web/app/                   Page, global styles, and metadata
web/components/dashboard/ Atlas controls, charts, and inspectors
web/components/map/       MapLibre + deck.gl visualization
web/lib/data/             Typed data loading, metrics, CSV export, tests
web/public/data/          Versioned public-data snapshot
web/scripts/              Map worker setup and static preview server
vercel.json               Vercel configuration (repository root)
web/vercel.json           Vercel configuration (web project root)
Dockerfile + compose.yml  Static Caddy container for a VPS
deploy/                   Caddy configurations and deployment guide
```
