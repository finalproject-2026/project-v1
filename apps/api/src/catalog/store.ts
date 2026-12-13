import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import {
  nearbyListSchema, spotDetailSchema, spotListSchema,
  type Coordinates, type NearbySpot, type SpotDetail, type SpotMarker,
} from "@guide/shared/catalog";

export type SpotCatalog = {
  listSpots(): Promise<SpotMarker[]>;
  getSpot(id: string): Promise<SpotDetail | null>;
  listNearby(origin: Coordinates): Promise<NearbySpot[]>;
};

const markerColumns = sql`
  spot.id,
  spot.name,
  category.value #>> '{}' AS category,
  jsonb_build_object('longitude', ST_X(spot.location), 'latitude', ST_Y(spot.location)) AS coordinates
`;

const publishedSpots = sql`
  FROM published_spots AS spot
  LEFT JOIN place_facts AS category
    ON category.place_id = spot.id AND category.fact_key = 'category' AND category.scope = 'default'
`;

export function createSpotCatalog(db: PgDatabase<PgQueryResultHKT>): SpotCatalog {
  return {
    async listSpots() {
      const result = await db.execute(sql`
        SELECT ${markerColumns}
        ${publishedSpots}
        ORDER BY spot.name, spot.id
      `) as { rows: unknown[] };
      return spotListSchema.parse({ spots: result.rows }).spots;
    },

    async listNearby({ latitude, longitude }) {
      const result = await db.execute(sql`
        SELECT ${markerColumns},
          ST_Distance(spot.location::geography,
            ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography) AS "distanceMetres"
        ${publishedSpots}
        ORDER BY "distanceMetres", spot.id
      `) as { rows: unknown[] };
      return nearbyListSchema.parse({ spots: result.rows }).spots;
    },

    async getSpot(id) {
      const result = await db.execute(sql`
        SELECT ${markerColumns},
          spot.coordinate_kind AS "coordinateKind",
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'text', text,
              'source', jsonb_build_object('label', source_label, 'url', source_url, 'verifiedAt', verified_at)
            ) ORDER BY position)
            FROM story_blocks WHERE place_id = spot.id AND locale = 'en'
          ), '[]'::jsonb) AS story,
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'key', fact_key,
              'scope', scope,
              'value', value,
              'source', jsonb_build_object('label', source_label, 'url', source_url, 'verifiedAt', verified_at)
            ) ORDER BY fact_key, scope)
            FROM place_facts WHERE place_id = spot.id AND value IS NOT NULL
          ), '[]'::jsonb) AS facts,
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'kind', hub.kind,
              'source', jsonb_build_object('label', link.source_label, 'url', link.source_url, 'verifiedAt', link.verified_at),
              'name', CASE WHEN title.value IS NOT NULL THEN jsonb_build_object(
                'value', title.value,
                'source', jsonb_build_object('label', title.source_label, 'url', title.source_url, 'verifiedAt', title.verified_at)
              ) END,
              'distance', CASE WHEN distance.value IS NOT NULL THEN jsonb_build_object(
                'metres', distance.value,
                'source', jsonb_build_object('label', distance.source_label, 'url', distance.source_url, 'verifiedAt', distance.verified_at)
              ) END
            ) ORDER BY link.scope)
            FROM place_facts link
            JOIN places hub ON hub.id = (link.value #>> '{}') AND link.fact_key = 'nearest_' || hub.kind::text
            LEFT JOIN place_facts title ON title.place_id = hub.id AND title.fact_key = 'name' AND title.scope = 'default'
            LEFT JOIN travel_legs leg ON leg.from_place_id = spot.id AND leg.to_place_id = hub.id AND leg.mode = 'car'
            LEFT JOIN leg_facts distance ON distance.leg_id = leg.id AND distance.fact_key = 'distance_metres'
              AND distance.scope = 'default'
            WHERE link.place_id = spot.id AND link.fact_key IN ('nearest_airport','nearest_railway_station','nearest_bus_stand')
          ), '[]'::jsonb) AS stations,
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'assetPath', asset_path,
              'caption', caption,
              'credit', credit,
              'source', jsonb_build_object('label', source_label, 'url', source_url, 'verifiedAt', verified_at)
            ) ORDER BY id)
            FROM photos WHERE place_id = spot.id
          ), '[]'::jsonb) AS photos
        ${publishedSpots}
        WHERE spot.id = ${id}
      `) as { rows: unknown[] };
      return result.rows.length ? spotDetailSchema.parse(result.rows[0]) : null;
    },
  };
}
