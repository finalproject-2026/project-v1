import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { workbookHeaders, type WorkbookTab } from "@guide/shared/workbook";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it } from "vitest";
import { buildApp } from "../src/app";
import { createSpotCatalog } from "../src/catalog/store";
import { createPlanningCatalog } from "../src/planner/catalog";
import { importWorkbook } from "../src/workbook/import";

const tabs = Object.keys(workbookHeaders) as WorkbookTab[];
type Fixture = Partial<Record<WorkbookTab, Record<string, unknown>[]>>;

async function writeWorkbook(directory: string, fixture: Fixture) {
  await Promise.all(tabs.map((tab) => {
    const header = workbookHeaders[tab];
    const records = (fixture[tab] ?? []).map((record) =>
      header.map((field) => '"' + String(record[field] ?? "").replaceAll('"', '""') + '"').join(","));
    return writeFile(join(directory, `${tab}.csv`), [header.join(","), ...records].join("\n") + "\n");
  }));
}

it("previews, applies, clears and rolls back an import in PostGIS", async () => {
  const client = new PGlite({ extensions: { postgis } });
  const directory = await mkdtemp(join(tmpdir(), "guide-import-"));
  const db = drizzle(client);
  const app = buildApp(createSpotCatalog(db), createPlanningCatalog(db));
  try {
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    const source = { source_label: "Test field notes", verified_at: "2026-01-02", verified_by: "Test reviewer" };
    const fact = { place_id: "test-spot", scope: "default", ...source };
    const freeFee = {
      ...fact, id: "test-fee", fact_key: "fee", scope: "adult",
      value: '{"amount_paise":0,"visitor_class":"adult","per":"person"}',
    };
    const fixture: Fixture = {
      places: [{ id: "test-spot", district_key: "chandrapur", kind: "spot" }],
      place_facts: [
        { ...fact, id: "test-name", fact_key: "name", value: "Test place" },
        { ...fact, id: "test-pin", fact_key: "entrance_coordinates", value: '{"longitude":79,"latitude":19}' },
        freeFee,
      ],
      story_blocks: [
        { ...source, id: "test-story", place_id: "test-spot", position: 1, locale: "en", text: "Fixture only." },
      ],
    };

    await writeWorkbook(directory, fixture);
    const preview = await importWorkbook(db, directory, "dry-run");
    expect(preview.issues).toEqual([]);
    expect(preview.changes.map(({ action }) => action)).toEqual(Array(5).fill("add"));
    expect((await client.query("SELECT * FROM places")).rows).toEqual([]);
    expect((await app.inject("/api/v1/spots")).json()).toEqual({ spots: [] });

    expect(await importWorkbook(db, directory, "apply")).toEqual(preview);
    const snapshot = await client.query("SELECT id, value, verified_at FROM place_facts ORDER BY id");
    expect((await client.query("SELECT id, name FROM published_spots")).rows).toEqual([{ id: "test-spot", name: "Test place" }]);
    expect((await app.inject("/api/v1/spots")).json()).toEqual({
      spots: [{ id: "test-spot", name: "Test place", category: null, coordinates: { longitude: 79, latitude: 19 } }],
    });
    const detail = await app.inject("/api/v1/spots/test-spot");
    expect(detail.statusCode).toBe(200);
    expect(detail.json().story).toEqual([
      { text: "Fixture only.", source: { label: "Test field notes", url: null, verifiedAt: "2026-01-02" } },
    ]);
    expect(detail.json().facts).toContainEqual({
      key: "fee", scope: "adult", value: { amount_paise: 0, visitor_class: "adult", per: "person" },
      source: { label: "Test field notes", url: null, verifiedAt: "2026-01-02" },
    });
    expect((await app.inject("/api/v1/spots/Unguarded")).statusCode).toBe(400);

    const repeated = await importWorkbook(db, directory, "apply");
    expect(repeated.changes.map(({ action }) => action)).toEqual(Array(5).fill("unchanged"));
    expect((await client.query("SELECT id, value, verified_at FROM place_facts ORDER BY id")).rows).toEqual(snapshot.rows);

    await writeWorkbook(directory, { place_facts: [{ ...freeFee, value: "" }] });
    expect((await importWorkbook(db, directory, "apply")).changes[0]?.action).toBe("unchanged");
    await writeWorkbook(directory, { place_facts: [{ ...freeFee, value: "", action: "clear" }] });
    expect((await importWorkbook(db, directory, "apply")).changes[0]?.action).toBe("clear");
    expect((await client.query("SELECT value FROM place_facts WHERE id = 'test-fee'")).rows).toEqual([{ value: null }]);
    expect((await importWorkbook(db, directory, "apply")).changes[0]?.action).toBe("unchanged");

    await writeWorkbook(directory, {
      place_facts: [{ ...freeFee, id: "different-fee" }],
      trails: [{ id: "test-trail", title: "Test trail", locale: "en", edition: 1 }],
      trail_stops: [{ id: "bad-stop", trail_id: "test-trail", position: 1, place_id: "test-spot", story_block_ids: "missing-story" }],
    });
    const invalid = await importWorkbook(db, directory, "apply");
    expect(invalid.changes).toEqual([]);
    expect(invalid.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ tab: "place_facts", row: 2, field: "scope" }),
      expect.objectContaining({ tab: "trail_stops", row: 2, field: "story_block_ids" }),
    ]));
    expect((await client.query("SELECT id FROM trails")).rows).toEqual([]);

    await client.exec("ALTER TABLE story_blocks ADD CONSTRAINT test_rollback CHECK (id <> 'reject-story')");
    await writeWorkbook(directory, {
      places: [{ id: "rollback-spot", district_key: "chandrapur", kind: "spot" }],
      story_blocks: [
        { ...source, id: "reject-story", place_id: "rollback-spot", position: 1, locale: "en", text: "Fixture only." },
      ],
    });
    await expect(importWorkbook(db, directory, "apply")).rejects.toThrow("story_blocks.csv:2");
    expect((await client.query("SELECT id FROM places ORDER BY id")).rows).toEqual([{ id: "test-spot" }]);

    const stop = { trail_id: "test-trail", place_id: "test-spot", story_block_ids: "test-story" };
    await writeWorkbook(directory, {
      trails: [{ id: "test-trail", title: "Test trail", locale: "en", edition: 1 }],
      trail_stops: [
        { ...stop, id: "stop-first", position: 1 },
        { ...stop, id: "stop-second", position: 2 },
      ],
    });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    await writeWorkbook(directory, {
      trail_stops: [
        { ...stop, id: "stop-first", position: 2 },
        { ...stop, id: "stop-second", position: 1 },
      ],
      place_facts: [{ ...fact, id: "test-pin", fact_key: "entrance_coordinates", action: "clear" }],
    });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    expect((await client.query("SELECT id FROM trail_stops ORDER BY position")).rows)
      .toEqual([{ id: "stop-second" }, { id: "stop-first" }]);
    expect((await client.query("SELECT id FROM published_spots")).rows).toEqual([]);
    expect((await app.inject("/api/v1/spots/test-spot")).statusCode).toBe(404);
    expect((await app.inject("/api/v1/nearby?longitude=79&latitude=91")).statusCode).toBe(400);
    expect((await app.inject("/api/v1/nearby?longitude=&latitude=19")).statusCode).toBe(400);
    expect((await app.inject("/api/v1/nearby?longitude=79&latitude=19")).json()).toEqual({ spots: [] });

    const locations = [{ id: "farther-test", longitude: 79.03 }, { id: "closer-test", longitude: 79.001 }];
    await writeWorkbook(directory, {
      places: locations.map(({ id }) => ({ id, district_key: "chandrapur", kind: "spot" })),
      place_facts: locations.flatMap(({ id, longitude }) => [
        { ...fact, id: `${id}-name`, place_id: id, fact_key: "name", value: id },
        {
          ...fact, id: `${id}-pin`, place_id: id,
          fact_key: id === "closer-test" ? "site_coordinates" : "entrance_coordinates",
          value: JSON.stringify({ longitude, latitude: 19 }),
        },
      ]),
      story_blocks: locations.map(({ id }) => ({
        ...source, id: `${id}-story`, place_id: id, position: 1, locale: "en", text: "Fixture only.",
      })),
    });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    const nearby = await app.inject("/api/v1/nearby?longitude=79&latitude=19");
    expect(nearby.statusCode).toBe(200);
    expect(nearby.headers["cache-control"]).toBe("private, no-store");
    const { spots: closest } = nearby.json();
    expect(closest.map(({ id }: { id: string }) => id)).toEqual(["closer-test", "farther-test"]);
    expect(closest[0].distanceMetres).toBeGreaterThan(100);
    expect(closest[0].distanceMetres).toBeLessThan(110);
    const site = (await app.inject("/api/v1/spots/closer-test")).json();
    expect(site.coordinateKind).toBe("site");
    const options = (await app.inject("/api/v1/plan/options")).json();
    expect(options.origins.map((p: { id: string }) => p.id)).not.toContain("closer-test");
    expect(site.facts.map(({ key }: { key: string }) => key)).toEqual(["name", "site_coordinates"]);

    await writeWorkbook(directory, {
      place_facts: [{
        ...fact, id: "closer-test-entrance", place_id: "closer-test", fact_key: "entrance_coordinates",
        value: '{"longitude":79.002,"latitude":19}',
      }],
    });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    expect((await app.inject("/api/v1/spots/closer-test")).json()).toMatchObject({
      coordinateKind: "entrance",
      coordinates: { longitude: 79.002, latitude: 19 },
    });
    await writeWorkbook(directory, {
      place_facts: [
        { ...fact, id: "test-hours", place_id: "farther-test", fact_key: "opening_hours",
          value: '[{"weekday":"sat","opens":"09:00","closes":"18:00"}]' },
        { ...fact, id: "test-duration", place_id: "farther-test", fact_key: "visit_duration_minutes", value: '{"min":30,"max":60}' },
      ],
      travel_legs: [{ id: "test-drive", from_place_id: "closer-test", to_place_id: "farther-test", mode: "car" }],
      leg_facts: [{ ...source, id: "test-time", leg_id: "test-drive", scope: "default", fact_key: "road_minutes", value: "25" }],
    });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    const trip = await app.inject({ method: "POST", url: "/api/v1/plan", payload: {
      originId: "closer-test", startDate: "2026-12-12", days: 1, start: "09:00", end: "17:00",
      visitors: [{ visitorClass: "adult", count: 2 }], vehicles: 1, budgetPaise: null,
      pace: "steady", interests: [], returnToOrigin: false,
    } });
    expect(trip.statusCode).toBe(200);
    expect(trip.json().days[0].stops).toMatchObject([{ id: "farther-test", arrival: "09:25", departure: "10:10" }]);
    expect(trip.json().unscheduled.map((p: { id: string }) => p.id)).toEqual(["closer-test"]);
    expect(trip.json().completeCosts).toBe(false);
    const transport: Fixture = {
      places: [{ id: "test-airport", kind: "airport", district_key: "chandrapur" }],
      place_facts: [
        { ...fact, place_id: "test-airport", id: "airport-title", fact_key: "name", value: "Test Airport" },
        { ...fact, place_id: "closer-test", id: "airport-link", fact_key: "nearest_airport", value: "test-airport" },
      ],
      travel_legs: [
        { id: "outbound", from_place_id: "closer-test", to_place_id: "test-airport", mode: "car" },
        { id: "inbound", from_place_id: "test-airport", to_place_id: "closer-test", mode: "car" },
      ],
      leg_facts: [
        { ...source, leg_id: "outbound", scope: "default", id: "airport-km", fact_key: "distance_metres", value: "8700" },
        { ...source, leg_id: "inbound", scope: "default", id: "return-km", fact_key: "distance_metres", value: "9500" },
      ],
    };
    await writeWorkbook(directory, transport);
    const check = await importWorkbook(db, directory, "dry-run");
    expect(check.issues).toEqual([]);
    const stations = async () => (await app.inject("/api/v1/spots/closer-test")).json().stations;
    expect(await stations()).toEqual([]);
    expect(await importWorkbook(db, directory, "apply")).toEqual(check);
    expect(await stations()).toMatchObject([{ kind: "airport", name: { value: "Test Airport" },
      distance: { metres: 8700, source: { verifiedAt: source.verified_at } } }]);
    expect((await importWorkbook(db, directory, "apply")).changes.every(change => change.action === "unchanged")).toBe(true);
    await writeWorkbook(directory, { leg_facts: [{ ...transport.leg_facts![0], value: "", action: "clear" }] });
    expect((await importWorkbook(db, directory, "apply")).issues).toEqual([]);
    expect(await stations()).toMatchObject([{ kind: "airport", distance: null }]);
  } finally {
    await app.close();
    await client.close();
    await Promise.all(tabs.map((tab) => unlink(join(directory, `${tab}.csv`)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    })));
    await rmdir(directory);
  }
}, 120_000);
