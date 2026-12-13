# Chandrapur tourism guide

Build one requested slice at a time. Use the [v1 plan](docs/implementation-plan.md) for scope and the [field checklist](docs/field-checklist.md) for editorial work.

## Stack and folders

Use pnpm workspaces and strict TypeScript.

| Path | Responsibility |
|---|---|
| `apps/web/` | Next.js App Router, Tailwind, MapLibre, browser speech, guest device saves and manual trail controls. |
| `apps/api/` | Fastify, Drizzle, PostgreSQL/PostGIS, migrations, spreadsheet import, deterministic scheduler and optional model adapter. Keep database credentials and provider keys here. |
| `packages/shared/` | Zod contracts shared by the importer, API and web client. |
| `data/templates/`, `docs/` | Blank workbook templates and project guidance. |
| `tests/e2e/` | Playwright visitor flows. Use Vitest for module tests and a disposable PostGIS database for import tests. |

## Tourism data

- Never invent tourism data. A candidate place, model response or remembered guess cannot establish a fact. Keep synthetic fixtures in tests.
- Unknown values stay null. Display **“Not available yet”** wherever a visitor expects a missing fact. Store zero only for a verified zero.
- Every factual value needs a source and a verified date. Store `source_label`, `source_url`, `verified_at` and `verified_by` directly on the claim. A firsthand oral report can use a field-note label and null URL. Keep the actual visit date separate. Never stamp an import date as verification.
- Source names, coordinates, story claims and road times as carefully as prices. Publish only images with recorded permission or reuse rights and the required credit. Keep private contacts out of published records.

## Coding and verification

- Keep the India camera defaults, bounds, padding and viewport-based minimum zoom together in the planned `apps/web/src/map/config.ts`. Follow the [boundary review and mobile map checks](docs/implementation-plan.md#india-map-and-camera) before selecting or changing the basemap style. Chandrapur is the only active district.
- Validate imports and HTTP inputs at their boundaries. Use stable workbook keys. Dry run makes zero writes. Apply validates the same rules and commits the whole batch in one transaction.
- The model may return only an ordered list of eligible spot IDs. Validate those IDs server-side. Use the same deterministic scheduler, fee arithmetic and constraint checks for model selections, fallback selections and chat edits.
- Use explicit units, integer paise, visitor-class and billing-unit scope, and Asia/Kolkata time for scheduling. Keep road minutes distinct from straight-line distance. Surface incomplete estimates.
- Keep guest edits scoped to the session. Save the validated itinerary on the visitor's device. Use English text and retain a locale column for stored story content.
- Run the relevant type check and tests. For imports, exercise rollback and repeat apply. For planner changes, cover an unavailable model and an incomplete fact. For browser changes, exercise the affected phone journey and report what you verified.
