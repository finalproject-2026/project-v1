import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, it } from "vitest";
import { placeFacts, places } from "../src/db/schema";

it("applies all migrations in a disposable PostGIS database", async () => {
  const client = new PGlite({ extensions: { postgis } });
  try {
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    const empty = await db.select().from(places);
    expect(empty).toEqual([]);

    await db.insert(places).values({ id: "test-place", districtKey: "chandrapur", kind: "spot" });
    await db.insert(placeFacts).values({
      id: "test-pin", placeId: "test-place", factKey: "entrance_coordinates", scope: "default",
      value: { longitude: 79, latitude: 19 },
      sourceLabel: "Test fixture", verifiedAt: "2026-01-02", verifiedBy: "Test reviewer",
    });

    const check = await client.query<{ nearby: boolean; srid: number }>(`
      SELECT ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint(79, 19), 4326)::geography, 1) AS nearby,
             ST_SRID(location) AS srid
      FROM place_facts
      WHERE id = 'test-pin'
    `);
    expect(check.rows).toEqual([{ nearby: true, srid: 4326 }]);
    await expect(db.insert(placeFacts).values({
      id: "test-unsourced", placeId: "test-place", factKey: "fee", scope: "adult",
      value: { amount_paise: 0, visitor_class: "adult", per: "person" },
    })).rejects.toThrow();
  } finally {
    await client.close();
  }
}, 120_000);
