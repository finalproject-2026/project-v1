-- Validate the final catalog when an import reorders stops or otherwise changes unique scopes.
ALTER TABLE place_facts
  DROP CONSTRAINT place_facts_place_id_fact_key_scope_unique,
  ADD CONSTRAINT place_facts_place_id_fact_key_scope_unique UNIQUE (place_id, fact_key, scope) DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
ALTER TABLE story_blocks
  DROP CONSTRAINT story_blocks_place_id_locale_position_unique,
  ADD CONSTRAINT story_blocks_place_id_locale_position_unique UNIQUE (place_id, locale, position) DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
ALTER TABLE travel_legs
  DROP CONSTRAINT travel_legs_from_place_id_to_place_id_mode_unique,
  ADD CONSTRAINT travel_legs_from_place_id_to_place_id_mode_unique UNIQUE (from_place_id, to_place_id, mode) DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
ALTER TABLE leg_facts
  DROP CONSTRAINT leg_facts_leg_id_fact_key_scope_unique,
  ADD CONSTRAINT leg_facts_leg_id_fact_key_scope_unique UNIQUE (leg_id, fact_key, scope) DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
ALTER TABLE trail_stops
  DROP CONSTRAINT trail_stops_trail_id_position_unique,
  ADD CONSTRAINT trail_stops_trail_id_position_unique UNIQUE (trail_id, position) DEFERRABLE INITIALLY IMMEDIATE;
--> statement-breakpoint
CREATE VIEW published_spots AS
SELECT place.id, place.district_key, name.value #>> '{}' AS name, entrance.location
FROM places AS place
JOIN place_facts AS name ON name.place_id = place.id
  AND name.fact_key = 'name' AND name.scope = 'default'
  AND jsonb_typeof(name.value) = 'string' AND name.value #>> '{}' <> ''
JOIN place_facts AS entrance ON entrance.place_id = place.id
  AND entrance.fact_key = 'entrance_coordinates' AND entrance.scope = 'default'
  AND entrance.location IS NOT NULL
WHERE place.kind = 'spot' AND EXISTS (
  SELECT 1 FROM story_blocks AS story
  WHERE story.place_id = place.id AND story.locale = 'en'
);
