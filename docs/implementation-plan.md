# Chandrapur tourism guide · six-week v1

## V1 scope

Two students, one district, 10–15 verified spots and one complete trail. The first field milestone is **two places a visitor can actually visit in sequence**. Collect their entrance pins, hours, visit lengths and the road time between them. This gives the team a way to test the planner by hand while collecting the rest of the district.

| Visitor or editor action | What ships |
|---|---|
| Explore the map | Open on all of India. Follow India → Maharashtra → Chandrapur → a verified spot. MapLibre clusters spot markers. Prefer a verified visitor entrance and use a sourced site location if the entrance is unknown. Tapping a spot opens a mobile bottom sheet with its English story, Listen/Stop, practical facts and a source and verification date beside each claim. Keep the story readable when browser speech is unavailable. |
| Find spots near me | The visitor can grant location access or drop and move a pin. Both paths list the same verified spots in straight-line distance order. Keep this distance separate from road travel time. |
| Plan and edit | A short form collects dates for 1–3 days, a verified starting point, daily time window, group and fee classes, INR budget, pace and interests. Plan car visits using collected road times. Support chat edits such as “make day two lighter.” |
| Save as a guest | “Save on this device” writes the latest validated itinerary, its inputs and calculation date to browser local storage. Reopen or replace it on that browser. Replanning uses current facts and works in a fresh guest session. Clearing site data removes the save. |
| Follow one trail | Highlight numbered stops on the map. Each chapter opens a sourced story and shows progress. Next, Skip, Pause and Resume work manually. Store the trail key, edition and position on the device so a reload resumes the chapter. Finish with a completion screen. |
| Publish a correction | Edit the spreadsheet, review the changed facts, dry-run the export and apply it in one transaction. The same workflow publishes the initial catalog and subsequent corrections. |

## Architecture and data

Use a pnpm monorepo with strict TypeScript. Next.js App Router, Tailwind and MapLibre serve the mobile web UI. Fastify serves the catalog and planner. Drizzle accesses PostgreSQL with PostGIS. Zod contracts are shared between the API, importer and web app. Keep the basemap style configurable and its attribution visible. Choose the style after the border comparison below. Serve the few cleared editorial photos as static web assets.

| Folder | Responsibility |
|---|---|
| `apps/web/` | Map, bottom sheet, speech, trail controls, planner chat, local saves and static photos. |
| `apps/api/` | Catalog reads, scheduler, guest sessions, model adapter, database schema, migrations and import CLI. |
| `packages/shared/` | Zod schemas for workbook rows, facts, planner inputs and API responses. |
| `data/templates/`, `docs/`, `tests/e2e/` | Blank workbook formats, field and implementation guides, and Playwright journeys. Keep test fixtures separate from actual catalog data. |

### India map and camera

Keep the launch bounds, geographic padding, screen padding, default view and viewport-based minimum zoom together in `apps/web/src/map/config.ts`. The map opens on India. Tap Maharashtra and then Chandrapur directly on the map, or use pinch, wheel and zoom controls. Zooming out to the minimum zoom restores the India overview.

**Coastal and border context (12 December 2026).** Blue water and neutral land distinguish the coastline from a land border. Sea and neighbouring-country names follow the visible part of each area. Foreign land displays geographic names only. The Survey of India outline determines where domestic street detail ends. The bundled context uses Natural Earth’s 1:50m country areas and 1:10m marine label areas. Verify the Arabian Sea near Mumbai, Pakistan near Amritsar, and a clear inland view near Chandrapur. [Natural Earth country areas](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/) · [Natural Earth marine areas](https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-physical-labels/)

- **Country extent.** Start from the requested approximate bounds (west 68.1, south 6.5, east 97.4, north 35.7). Expand them to contain the entire Survey of India outline, including Lakshadweep and the Andaman and Nicobar Islands. In particular, the official mainland extent reaches about 37.1°N and 97.42°E. Store the reviewed enclosing box in the config and derive `maxBounds` by adding a small, separately adjustable margin. [Government of India geographic extent](https://www.eoidjibouti.gov.in/page/fact-sheet-india/) · [Survey of India political map](https://surveyofindia.gov.in/pages/political-map-of-india)
- **Viewport fit.** The map canvas fills the panel at every zoom. Fit the India outline using MapLibre's `cameraForBounds` and use that fractional zoom for home and `minZoom`. Compute padded camera bounds that accommodate the full panel at home zoom. On a window resize or rotation, refit the national overview or preserve the center and zoom of a closer view. [MapLibre camera and bounds API](https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/)
- **Navigation limits.** Apply padded `maxBounds`, disable repeated world copies, and enforce the same camera policy for touch, wheel, keyboard, cluster expansion and Near Me recentering. A bounding rectangle includes neighboring territory. Use the reviewed India polygon, including its islands, to constrain camera centers during exploration. At the minimum zoom, hold the center at the overview. A location outside India leaves the camera in place and offers the manual pin.
- **Active content.** Only Maharashtra leads to a district, and only Chandrapur leads to spots. Give these destinations explicit zoom targets. Other states and districts are basemap context. Bind click, focus and selection only to the active targets, their clusters and verified spots. Manual pin placement is a separate, explicit Near Me action.

### Boundary review before provider selection

India's Department of Science and Technology identifies Survey of India (SoI) political maps or digital boundary data as the standard for depicting political boundaries at every scale. Use the current SoI Political Map of India as the visual reference and record its edition. [DST geospatial guidelines, clause xiii](https://onlinemaps.surveyofindia.gov.in/GeospatialGuidelines.aspx) · [SoI reference editions](https://surveyofindia.gov.in/pages/political-map-of-india)

| Candidate checked | Published rendering behavior | Implication for the guide |
|---|---|---|
| MapTiler vector styles | Its designer offers India as a preferred border view. The provider describes selecting Indian-claim features for Kashmir. [MapTiler disputed borders](https://docs.maptiler.com/guides/map-design/worldview/borders/) | Preview a specific style with India fixed for all visitors. Record the style version and inspect all boundary and label layers at the launch zooms. |
| HERE Map Image API | The provider's Jammu and Kashmir/Ladakh example shows dashed disputed borders in its default international view and documents a different image with the Indian view selected. [HERE rendering examples](https://docs.here.com/map-rendering/docs/political-views) | A generic tile preview or an English-language setting alone cannot establish how the Indian border renders. |

Use SoI's 2026 English Political Map as the visual reference for the full national border and its downloadable generalized vector outline for local camera and boundary comparisons. Transforming the shapefile from its declared Lambert projection to WGS84 gave west 68.1775, south 6.7528, east 97.4129 and north 37.0883. The prototype can start with the enclosing box 68.1, 6.5, 97.5, 37.2 before adding camera padding. The shapefile contains roughly 630,000 vertices. Use a simplified derivative for web rendering and check that the islands remain visible. The outline's published usage notice permits research and website use and excludes commercial use. A MapTiler preview of the exact India style requires a configured style and API key. [SoI political map](https://surveyofindia.gov.in/pages/political-map-of-india) · [SoI outline download](https://surveyofindia.gov.in/pages/outline-maps-of-india) · [SoI usage notice](https://surveyofindia.gov.in/documents/ibd-vectorformat.pdf) · [MapTiler preview requirements](https://docs.maptiler.com/guides/developer/credentials/api-key/)

**Selection remains open.** Before adopting a style, compare screenshots of its exact rendering with SoI at the India overview and closer zooms. Inspect the full perimeter, especially Jammu and Kashmir, Ladakh and Arunachal Pradesh, along with island coverage, boundary line types, labels and territorial fills. Report the style/version, setting, reference edition and any discrepancies to the project owner. If discrepancies remain, evaluate a vector basemap with conflicting political layers suppressed and a SoI boundary layer carrying the required attribution. Repeat the comparison on that combined rendering.

**Street context in the working map (11 December 2026).** Survey of India supplies the national outline and internal boundaries. The India overview shows states. District lines appear near the state view. Streets appear at an approximate camera altitude of 100 km, calculated from the viewport height, latitude and vertical field of view. Lake names sit over the water, and route shields show highway references along their roads. Both use the OpenFreeMap vector tile attributes. Tourist labels come from the published catalog. [Tile metadata](https://tiles.openfreemap.org/planet) · [Layer schema](https://openmaptiles.org/schema/)

The web app serves a 5-by-5 square of original OpenFreeMap tiles at each zoom from 8 through 14 around the two Chandrapur city temples. The tiles in `apps/web/public/maps/streets` come from planet edition `20261122_124456_pt`, retrieved on 10–11 December 2026. Closer views reuse the zoom-14 tiles. Outside these squares the app redirects tile requests to the current provider edition. Credit remains visible on the map. [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [OpenStreetMap data licence](https://www.openstreetmap.org/copyright)

### Manual map acceptance check for week 2

For the city approach, the map prepares a georeferenced road-and-water preview from the same 25 zoom-14 tiles. It fades in at the street threshold while the vector tiles provide street names and building footprints. Check the preview with the vector requests delayed, then release them and check that the roads align.

1. Cold-open on a portrait phone (e.g. 390 × 844) and a laptop (e.g. 1440 × 900). The first visible frame contains the complete mainland and both island groups. Inspect the corners and the northern edge. The overview should use the available limiting dimension with only its configured padding.
2. Pinch, scroll and press zoom-out repeatedly. Drag hard toward each edge at overview and closer zooms. A world view, world copies and a camera centered in another country must stay unreachable. Rotate the phone and resize the laptop, then repeat.
3. On a physical phone tap through India → Maharashtra → Chandrapur → cluster → spot. Check that transitions finish smoothly, a tap opens the correct bottom sheet, and tapping an inactive state or district opens no content. Rotate at the spot and confirm the camera stays there. Zoom back out to India and check both island groups again.
4. At city zoom, check that both temple names are legible against the street network, a mapped road name follows its street and tapping a temple name opens the matching story. Confirm there are no business or house-number labels.
5. At the India overview, check the uniform land fill and state names. Open Chandrapur and follow the thicker state border with Telangana. Check that thin district boundaries and district names remain visible on both sides. Repeat at the Bihar–West Bengal border. At the street threshold, check that locality names take over and the caption follows the district under the map centre. Repeat using wheel or pinch zoom and after rotating the phone.

   District boundaries and interior label points come from the Survey of India PAN India district shapefile. The bundled edition contains 782 named districts across 36 states and union territories. To refresh the two district assets, run `node --env-file=apps/api/.env.local apps/api/scripts/build-district-map.cjs "<path-to-District_Boundary-without-extension>"` from the project root with PostGIS running. The export uses the same simplification tolerance in metres throughout India.
   Refresh the shared state-border asset from the same source with Mapshaper 0.8.22. Run `mapshaper "<path-to-District_Boundary.shp>" -filter "!!STATE_UT" -clean -dissolve STATE_UT -innerlines -simplify dp interval=100 -proj wgs84 -o format=geojson precision=0.00001 apps/web/public/maps/india-state-borders.geojson`. Dissolving by state before extracting shared lines removes internal district seams. The 100-metre simplification runs in the source projection.

6. At the initial India view on phone and laptop, verify all 36 named states and union territories are readable without zooming. Check that an interior label fits within its boundary and that each displaced name has a leader ending inside the correct region. Check for overlapping names and map controls, then zoom to Maharashtra and back.

### Nine tables

For each factual value, store **source_label, source_url, verified_at and verified_by on the row that owns the claim**. A dated field report can have a null URL and a public label such as “Ticket counter, field note [reference].” Keep observation date separate from verification date. The reviewer supplies the latter. Split claims with different sources into separate rows.

| Table | Contents |
|---|---|
| `places` | Stable place ID, district key and record type (spot, bus stand or railway station). A schedulable spot represents one visitor entrance. Use the same ID on map, trail and itinerary. |
| `place_facts` | Place ID, fact key, scope, typed value and direct source fields. Covers name, category, site and entrance coordinates, fee by class/unit, opening intervals, last entry, closed dates, seasonal preferences, visit duration and nearest-hub identity. An entrance pin has a stored PostGIS point. |
| `story_blocks` | Place ID, sequence, English text, locale and direct source fields. A block groups claims supported by the same source. Attribute oral histories to the teller by the agreed public name or role. |
| `travel_legs` | Stable leg key, from/to place IDs and mode. Each direction has its own record. Covers hub-to-spot and spot-to-spot travel. |
| `leg_facts` | Leg ID, key, typed value and direct source fields. Road minutes, distance and documented transport charges can each cite their own source. |
| `photos` | Place ID, static asset path, caption, creator, permission/license reference, credit and direct source fields. Limit import to cleared editorial assets. |
| `trails` | Stable trail key, editorial title, locale and edition. Publish one row for launch. |
| `trail_stops` | Trail ID, unique position, spot ID and chapter story-block references. Reuse the reviewed text from the spot sheet. |
| `guest_sessions` | Expiring opaque session token hash, current inputs, validated plan and revision. A browser cookie identifies the guest. Keep one working plan per session. |

English is the only stored content language in v1. Unknown values stay null and render as **“Not available yet”**. An absent optional fact also reads as null. Zero means a verified zero, including a genuinely free ticket. Store money in integer paise and schedule in Asia/Kolkata local time.

### Spreadsheet import

Use one reviewed workbook with named tabs matching the catalog tables. Export the tabs to CSV and pass the directory to one CLI. Use stable workbook keys so corrections address the same rows. The guest-session table is runtime data.

1. **Dry run** parses the complete batch and reports adds, changes and errors by tab, row and field. Check references, coordinate ranges, fee units, hours, conflicting scopes, photo permission and source fields on every populated claim. A public spot needs a verified name, a sourced site location or visitor entrance, and a sourced English story. Other missing fields can stay blank.
2. **Apply** repeats the checks against the current database, then upserts the batch in one transaction. A bad row rolls back the entire batch. Running the same export twice leaves identical content. Omitted rows are untouched. To withdraw a claim, include its stable key and an explicit clear action that restores the public value to null.

### Deterministic planner and chat

1. The server retrieves eligible published spot IDs for the dates and constraints. Use verified visitor entrances, verified starting points and collected directional legs for v1. Ask whether to include a return to the daily origin. A verified return leg must exist when requested.
2. The optional model adapter receives the eligible catalog and returns **only an ordered array of spot IDs**. Reject unknown, duplicate or out-of-scope IDs, malformed output and extra fields. On rejection, timeout or provider outage, use a stable server ranking by interest match and spot ID.
3. The same scheduler handles either order. It assigns stops to days, adds road and visit minutes, and applies opening hours, last entry, dated closures and sourced seasonal windows. Missing travel or timing inputs leave that stop unscheduled with a reason. Sum documented entry and transport costs by visitor class and billing unit. Skip a stop if adding it would take known group charges over budget. Show the known group subtotal and missing costs separately. A partial subtotal cannot establish budget fit. Meals, lodging and travel into the district sit outside the estimate.
4. Handle a small vocabulary of chat edits in server code. “Make day two lighter” lowers that day's stop limit and re-runs the scheduler for it, keeping the other days fixed. Ask for clarification if the day or edit is ambiguous. Validate the resulting full itinerary before replacing the guest's plan. An already minimal day gets an explanation. This path also works when the model is unavailable.

**API.** Under `/api/v1`, use `GET /spots` for lightweight markers, `GET /spots/:id` for detail, `GET /nearby` for distance from coordinates and `GET /trail` for the single ordered trail. Use `POST /plan` for a new guest plan and `POST /plan/edits` for an edit against its current revision. Check the session cookie on edits. Saving a trip on the device requires no endpoint.

## Six-week schedule

Student A owns the importer and planner. Student B owns the visitor UI and coordinates field collection. Each numbered task is a separate work item. Aim to finish feature work in week 4.

| Week | Tasks in order | Acceptance criteria |
|---|---|---|
| 1 · First verified records | ① Set up the workspace and database. ② Define the workbook and direct-source columns. ③ Implement import dry run and atomic apply. Collect the first connected pair in parallel. | A dated oral report imports with a null URL. An unsourced price identifies its sheet and row. A bad final row leaves earlier rows unchanged. Importing the same valid batch twice creates no duplicates. |
| 2 · Browse on a phone | ① Compare candidate border rendering with SoI and report the result before choosing the style. ② Serve markers and details and build the bounded India map, clusters and bottom sheet. ③ Add Listen/Stop, device location and pin fallback. | Pass the phone and laptop map checks above. The sheet shows a story, cited fee and date or “Not available yet.” Audio stops on dismissal. Denying location still allows nearby search from a pin. |
| 3 · Usable itinerary | ① Implement the scheduler and cost arithmetic. ② Connect the form and optional ID selector. ③ Add guest sessions, local save and the day-specific chat edit. | Hand-check a two-stop group's arrival times and fees. A closure excludes a stop. An invalid model ID or timeout triggers fallback. A two-day edit preserves day one. A saved plan reopens after a refresh. |
| 4 · Complete the journey | ① Import the trail and wire manual controls. ② Finish the 10–15-spot catalog. ③ Walk the trail and test the full map → plan → edit → save journey on a phone. | Every trail stop opens its chapter. Skip advances, Pause survives a reload, Resume restores position and the last stop completes the trail. One real multi-day plan uses sourced legs and shows any missing costs. |
| 5 · Field check and slack | Reserve two team working days for a field recheck and fixes. Leave three days unassigned. | Compare one published route and price breakdown with the field sheet. Correct discrepancies through the importer and rerun the affected journey. |
| 6 · Release and slack | Reserve two team working days for deployment and a phone smoke test. Leave three days unassigned for spillover. | On the release URL, check the catalog count, source labels and dates, one guest edit, one manual-pin search and trail completion. Launch when the checks pass. |

### First three coding-assistant prompts

1. **Foundation.** “Read AGENTS.md and the v1 plan. Set up the strict pnpm workspace, web and API entry points, shared schemas package and local PostGIS. Show the type-check and health-check results. Leave the catalog empty.”
2. **Workbook contract.** “Implement the catalog schema and blank CSV templates from the nine-table design. Validate an oral source without a URL, a verified zero fee and an unknown fee. Report errors by tab, row and field. Use isolated fixtures.”
3. **Import.** “Implement dry run and transactional apply using the same validator and stable keys. Demonstrate zero dry-run writes, rollback on a bad final row, an explicit clear, and identical content on re-import.”

## Later

| Removed or simplified | Reason |
|---|---|
| Visitor uploads, ratings, reviews and moderation queue. Admin screens. | The two editors can publish through one reviewed spreadsheet. |
| Email-link login, cloud saves, saved-trip history and cross-device sync. | A guest session plus a device save covers the launch journey. Consider login only if the release passes early and time remains. |
| Separate evidence tables and translation review. | Direct attribution on each claim and English content with a locale column cover the launch catalog. |
| Live road routing from arbitrary origins, airport comparisons and additional trails. | Verifying a connected set of road legs keeps estimates testable within six weeks. The manual Near Me pin works within the India map. |
| GPS trail arrival, offline downloads and offline planning. | Manual progression and an online guide meet the field-test goal with fewer device-specific failure modes. |
