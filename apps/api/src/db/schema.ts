import { sql } from "drizzle-orm";
import {
  check, date, geometry, index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique,
} from "drizzle-orm/pg-core";

export const placeKind = pgEnum("place_kind", ["spot", "bus_stand", "railway_station", "airport"]);
export const travelMode = pgEnum("travel_mode", ["car", "walk"]);

function provenance() {
  return {
    sourceLabel: text("source_label"),
    sourceUrl: text("source_url"),
    verifiedAt: date("verified_at"),
    verifiedBy: text("verified_by"),
    observedOn: text("observed_on"),
  };
}

function reviewedProvenance() {
  return {
    ...provenance(),
    sourceLabel: text("source_label").notNull(),
    verifiedAt: date("verified_at").notNull(),
    verifiedBy: text("verified_by").notNull(),
  };
}

export const places = pgTable("places", {
  id: text().primaryKey(),
  districtKey: text("district_key").notNull(),
  kind: placeKind().notNull(),
}, (table) => [index("places_district_kind_idx").on(table.districtKey, table.kind)]);

export const placeFacts = pgTable("place_facts", {
  id: text().primaryKey(),
  placeId: text("place_id").notNull().references(() => places.id),
  factKey: text("fact_key").notNull(),
  scope: text().notNull(),
  value: jsonb(),
  location: geometry({ type: "point", mode: "xy", srid: 4326 }).generatedAlwaysAs(sql`
    CASE WHEN fact_key = 'entrance_coordinates' AND value IS NOT NULL THEN
      ST_SetSRID(ST_MakePoint((value->>'longitude')::double precision, (value->>'latitude')::double precision), 4326)
    END
  `),
  ...provenance(),
}, (table) => [
  unique().on(table.placeId, table.factKey, table.scope),
  index("place_facts_location_idx").using("gist", table.location),
  check("place_facts_reviewed", sql`${table.value} IS NULL OR (${table.sourceLabel} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL AND ${table.verifiedBy} IS NOT NULL)`),
  check("place_facts_coordinates", sql`fact_key NOT IN ('entrance_coordinates', 'site_coordinates') OR value IS NULL OR (
    jsonb_typeof(value->'longitude') = 'number' AND jsonb_typeof(value->'latitude') = 'number'
    AND (value->>'longitude')::double precision BETWEEN -180 AND 180
    AND (value->>'latitude')::double precision BETWEEN -90 AND 90
  ) IS TRUE`),
]);

export const storyBlocks = pgTable("story_blocks", {
  id: text().primaryKey(),
  placeId: text("place_id").notNull().references(() => places.id),
  position: integer().notNull(),
  locale: text().notNull(),
  text: text().notNull(),
  ...reviewedProvenance(),
}, (table) => [
  unique().on(table.placeId, table.locale, table.position),
  check("story_blocks_positive_position", sql`${table.position} > 0`),
]);

export const travelLegs = pgTable("travel_legs", {
  id: text().primaryKey(),
  fromPlaceId: text("from_place_id").notNull().references(() => places.id),
  toPlaceId: text("to_place_id").notNull().references(() => places.id),
  mode: travelMode().notNull(),
}, (table) => [
  unique().on(table.fromPlaceId, table.toPlaceId, table.mode),
  check("travel_legs_different_endpoints", sql`${table.fromPlaceId} <> ${table.toPlaceId}`),
]);

export const legFacts = pgTable("leg_facts", {
  id: text().primaryKey(),
  legId: text("leg_id").notNull().references(() => travelLegs.id),
  factKey: text("fact_key").notNull(),
  scope: text().notNull(),
  value: jsonb(),
  ...provenance(),
}, (table) => [
  unique().on(table.legId, table.factKey, table.scope),
  check("leg_facts_reviewed", sql`${table.value} IS NULL OR (${table.sourceLabel} IS NOT NULL AND ${table.verifiedAt} IS NOT NULL AND ${table.verifiedBy} IS NOT NULL)`),
]);

export const photos = pgTable("photos", {
  id: text().primaryKey(),
  placeId: text("place_id").notNull().references(() => places.id),
  assetPath: text("asset_path").notNull(),
  caption: text().notNull(),
  creator: text().notNull(),
  permissionRef: text("permission_ref").notNull(),
  credit: text().notNull(),
  ...reviewedProvenance(),
});

export const trails = pgTable("trails", {
  id: text().primaryKey(),
  title: text().notNull(),
  locale: text().notNull(),
  edition: integer().notNull(),
}, (table) => [check("trails_positive_edition", sql`${table.edition} > 0`)]);

export const trailStops = pgTable("trail_stops", {
  id: text().primaryKey(),
  trailId: text("trail_id").notNull().references(() => trails.id),
  position: integer().notNull(),
  placeId: text("place_id").notNull().references(() => places.id),
  storyBlockIds: text("story_block_ids").array().notNull(),
}, (table) => [
  unique().on(table.trailId, table.position),
  check("trail_stops_positive_position", sql`${table.position} > 0`),
  check("trail_stops_has_chapter", sql`cardinality(${table.storyBlockIds}) > 0`),
]);

export const guestSessions = pgTable("guest_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  currentInputs: jsonb("current_inputs"),
  validatedPlan: jsonb("validated_plan"),
  revision: integer().default(0).notNull(),
}, (table) => [index("guest_sessions_expiry_idx").on(table.expiresAt)]);
