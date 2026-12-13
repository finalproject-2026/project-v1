ALTER TABLE "place_facts" DROP CONSTRAINT "place_facts_entrance";--> statement-breakpoint
ALTER TABLE "place_facts" ADD CONSTRAINT "place_facts_coordinates" CHECK (fact_key NOT IN ('entrance_coordinates', 'site_coordinates') OR value IS NULL OR (
    jsonb_typeof(value->'longitude') = 'number' AND jsonb_typeof(value->'latitude') = 'number'
    AND (value->>'longitude')::double precision BETWEEN -180 AND 180
    AND (value->>'latitude')::double precision BETWEEN -90 AND 90
  ) IS TRUE);
--> statement-breakpoint
CREATE OR REPLACE VIEW published_spots AS
SELECT place.id, place.district_key, name.value #>> '{}' AS name,
  COALESCE(
    entrance.location,
    ST_SetSRID(ST_MakePoint((site.value->>'longitude')::double precision, (site.value->>'latitude')::double precision), 4326)
  )::geometry(Point) AS location,
  CASE WHEN entrance.location IS NOT NULL THEN 'entrance' ELSE 'site' END AS coordinate_kind
FROM places AS place
JOIN place_facts AS name ON name.place_id = place.id
  AND name.fact_key = 'name' AND name.scope = 'default'
  AND jsonb_typeof(name.value) = 'string' AND name.value #>> '{}' <> ''
LEFT JOIN place_facts AS entrance ON entrance.place_id = place.id
  AND entrance.fact_key = 'entrance_coordinates' AND entrance.scope = 'default'
LEFT JOIN place_facts AS site ON site.place_id = place.id
  AND site.fact_key = 'site_coordinates' AND site.scope = 'default'
WHERE place.kind = 'spot'
  AND (entrance.location IS NOT NULL OR site.value IS NOT NULL)
  AND EXISTS (
    SELECT 1 FROM story_blocks AS story
    WHERE story.place_id = place.id AND story.locale = 'en'
  );
