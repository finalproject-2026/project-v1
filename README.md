# Chandrapur Travel Guide

The foundation consists of a Next.js web entry point, a Fastify API and shared TypeScript/Zod contracts. The public catalog starts empty. Candidate records live in `data/research/` for editorial review.

## Run locally

Use Node.js 22.13 or newer and pnpm 10.32.1. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [the web app](http://127.0.0.1:3000) or [the API health endpoint](http://127.0.0.1:3001/api/v1/health). The health route responds with `{"status":"ok"}` when Fastify is serving requests. Both entry points can run before the database starts.

Set `DATABASE_URL` before starting the API or put it in the ignored `apps/api/.env.local` file. For ElevenLabs narration, set `ELEVENLABS_API_KEY` and optionally `ELEVENLABS_VOICE_ID` in the same server-only file. Restart the API after changing these values. With the database migrated, `GET /api/v1/spots` returns published markers and `GET /api/v1/spots/:id` returns sourced detail. `GET /api/v1/nearby` accepts `latitude` and `longitude` and orders published spots by straight-line distance in metres. An empty published catalog returns an empty list.

### Local map preview

The MapLibre preview requires local WGS84 GeoJSON files under `apps/web/public/maps/`. The preview assets stay out of Git under the Survey of India outline's non-commercial usage terms. Use the official [country outline](https://surveyofindia.gov.in/pages/outline-maps-of-india) for `india-outline.geojson` and the [administrative data](https://surveyofindia.gov.in/pages/administrative-boundary-data-base-abdb-) for `india-admin.geojson`. The web scripts copy the matching MapLibre worker into the same directory before development or build.

For the full preview, also supply `india-districts.geojson`, `india-district-labels.geojson`, `india-state-borders.geojson`, `india-context.geojson` and `chandrapur-street-preview.png` in that directory. The map preparation scripts are in `apps/api/scripts/`. The local `streets/` tile cache is optional. The planned comparison of the final tile style against the 2026 Survey of India reference still applies before release.

On this Windows checkout, pnpm is also available in the ignored `.local-tools` directory. If PowerShell cannot find Node or pnpm, run the following from the project root in the current terminal:

```powershell
$env:Path = "C:\Program Files\nodejs;$PWD\.local-tools\node_modules\.bin;$env:Path"
pnpm.cmd dev
```

## Local database

With Docker Compose available, choose a private, URL-safe database password. Set `POSTGRES_PASSWORD` in a local `.env` at the repository root. If using an existing database volume, use its current password. Set `DATABASE_URL` in `apps/api/.env.local` to `postgresql://guide:<your-password>@127.0.0.1:5432/guide`, replacing the placeholder. Both files are ignored by Git. Then run:

```sh
pnpm db:up
pnpm db:check
```

The check queries `PostGIS_Full_Version()` in the `guide` database. Compose binds PostgreSQL to loopback port 5432 and persists it in a named volume. Set `POSTGRES_PORT` to change the port and update the connection URL accordingly. Use `pnpm db:stop` to stop the database and retain its data.

On a Windows machine running Docker Engine inside Ubuntu 24.04 on WSL 2, run the equivalent commands from the Windows project directory:

```powershell
wsl -d Ubuntu-24.04 -u root --exec docker compose up -d --wait db
wsl -d Ubuntu-24.04 -u root --exec docker compose exec -T db psql -U guide -d guide -c "SELECT PostGIS_Full_Version();"
wsl -d Ubuntu-24.04 -u root --exec docker compose logs --follow db
```

Keep the log command open while working if WSL stops the instance when idle. Run `docker compose stop db` through the same WSL command to stop PostGIS while keeping the volume.

Run `pnpm db:check:embedded` on a machine without a working local PostGIS server. It applies the same migrations in disposable PostgreSQL/PostGIS through PGlite and checks that a stored pin supports a spatial query. The app's server database remains PostgreSQL/PostGIS via Compose.

## Workbook

Copy the [blank CSV tabs](data/templates) into a working directory. Use the same tab names when exporting CSV from a spreadsheet. From the project root, validate an export with:

```sh
pnpm workbook:validate data/templates
```

The command checks CSV format and row values and reports errors by tab, row and field. See the [workbook field guide](data/templates/README.md) for accepted values.

After starting the Compose database, load `DATABASE_URL` into the current PowerShell session and apply the schema.

```powershell
$env:DATABASE_URL = node --env-file=apps/api/.env.local -p "process.env.DATABASE_URL"
pnpm db:migrate
pnpm workbook:import --dry-run path/to/reviewed-export
pnpm workbook:import --apply path/to/reviewed-export
```

Dry run reads the database and reports adds, updates, clears and unchanged rows. Apply validates the batch again inside a transaction. Omitted rows and blank values on existing facts keep their stored values. Use `action=clear` with the existing fact ID, subject, fact key and scope to withdraw it. A public spot needs an approved name, at least one sourced English story block and a verified entrance or a sourced site location. Directions use verified entrance coordinates.

For the two reviewed Chandrapur temples, use `data/reviewed/chandrapur-temples` as the import directory.

## Verify

```sh
pnpm typecheck
pnpm test
pnpm --filter @guide/web build
```

The [implementation plan](docs/implementation-plan.md) covers the workbook contract and subsequent milestones.
