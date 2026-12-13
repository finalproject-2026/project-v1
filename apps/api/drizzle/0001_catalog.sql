CREATE TYPE "public"."place_kind" AS ENUM('spot', 'bus_stand', 'railway_station');--> statement-breakpoint
CREATE TYPE "public"."travel_mode" AS ENUM('car', 'walk');--> statement-breakpoint
CREATE TABLE "guest_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"current_inputs" jsonb,
	"validated_plan" jsonb,
	"revision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leg_facts" (
	"id" text PRIMARY KEY NOT NULL,
	"leg_id" text NOT NULL,
	"fact_key" text NOT NULL,
	"scope" text NOT NULL,
	"value" jsonb,
	"source_label" text,
	"source_url" text,
	"verified_at" date,
	"verified_by" text,
	"observed_on" text,
	CONSTRAINT "leg_facts_leg_id_fact_key_scope_unique" UNIQUE("leg_id","fact_key","scope"),
	CONSTRAINT "leg_facts_reviewed" CHECK ("leg_facts"."value" IS NULL OR ("leg_facts"."source_label" IS NOT NULL AND "leg_facts"."verified_at" IS NOT NULL AND "leg_facts"."verified_by" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "photos" (
	"id" text PRIMARY KEY NOT NULL,
	"place_id" text NOT NULL,
	"asset_path" text NOT NULL,
	"caption" text NOT NULL,
	"creator" text NOT NULL,
	"permission_ref" text NOT NULL,
	"credit" text NOT NULL,
	"source_label" text NOT NULL,
	"source_url" text,
	"verified_at" date NOT NULL,
	"verified_by" text NOT NULL,
	"observed_on" text
);
--> statement-breakpoint
CREATE TABLE "place_facts" (
	"id" text PRIMARY KEY NOT NULL,
	"place_id" text NOT NULL,
	"fact_key" text NOT NULL,
	"scope" text NOT NULL,
	"value" jsonb,
	"location" geometry(point) GENERATED ALWAYS AS (
    CASE WHEN fact_key = 'entrance_coordinates' AND value IS NOT NULL THEN
      ST_SetSRID(ST_MakePoint((value->>'longitude')::double precision, (value->>'latitude')::double precision), 4326)
    END
  ) STORED,
	"source_label" text,
	"source_url" text,
	"verified_at" date,
	"verified_by" text,
	"observed_on" text,
	CONSTRAINT "place_facts_place_id_fact_key_scope_unique" UNIQUE("place_id","fact_key","scope"),
	CONSTRAINT "place_facts_reviewed" CHECK ("place_facts"."value" IS NULL OR ("place_facts"."source_label" IS NOT NULL AND "place_facts"."verified_at" IS NOT NULL AND "place_facts"."verified_by" IS NOT NULL)),
	CONSTRAINT "place_facts_entrance" CHECK (fact_key <> 'entrance_coordinates' OR value IS NULL OR (
    jsonb_typeof(value->'longitude') = 'number' AND jsonb_typeof(value->'latitude') = 'number'
    AND (value->>'longitude')::double precision BETWEEN -180 AND 180
    AND (value->>'latitude')::double precision BETWEEN -90 AND 90
  ) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "places" (
	"id" text PRIMARY KEY NOT NULL,
	"district_key" text NOT NULL,
	"kind" "place_kind" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "story_blocks" (
	"id" text PRIMARY KEY NOT NULL,
	"place_id" text NOT NULL,
	"position" integer NOT NULL,
	"locale" text NOT NULL,
	"text" text NOT NULL,
	"source_label" text NOT NULL,
	"source_url" text,
	"verified_at" date NOT NULL,
	"verified_by" text NOT NULL,
	"observed_on" text,
	CONSTRAINT "story_blocks_place_id_locale_position_unique" UNIQUE("place_id","locale","position"),
	CONSTRAINT "story_blocks_positive_position" CHECK ("story_blocks"."position" > 0)
);
--> statement-breakpoint
CREATE TABLE "trail_stops" (
	"id" text PRIMARY KEY NOT NULL,
	"trail_id" text NOT NULL,
	"position" integer NOT NULL,
	"place_id" text NOT NULL,
	"story_block_ids" text[] NOT NULL,
	CONSTRAINT "trail_stops_trail_id_position_unique" UNIQUE("trail_id","position"),
	CONSTRAINT "trail_stops_positive_position" CHECK ("trail_stops"."position" > 0),
	CONSTRAINT "trail_stops_has_chapter" CHECK (cardinality("trail_stops"."story_block_ids") > 0)
);
--> statement-breakpoint
CREATE TABLE "trails" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"locale" text NOT NULL,
	"edition" integer NOT NULL,
	CONSTRAINT "trails_positive_edition" CHECK ("trails"."edition" > 0)
);
--> statement-breakpoint
CREATE TABLE "travel_legs" (
	"id" text PRIMARY KEY NOT NULL,
	"from_place_id" text NOT NULL,
	"to_place_id" text NOT NULL,
	"mode" "travel_mode" NOT NULL,
	CONSTRAINT "travel_legs_from_place_id_to_place_id_mode_unique" UNIQUE("from_place_id","to_place_id","mode"),
	CONSTRAINT "travel_legs_different_endpoints" CHECK ("travel_legs"."from_place_id" <> "travel_legs"."to_place_id")
);
--> statement-breakpoint
ALTER TABLE "leg_facts" ADD CONSTRAINT "leg_facts_leg_id_travel_legs_id_fk" FOREIGN KEY ("leg_id") REFERENCES "public"."travel_legs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "place_facts" ADD CONSTRAINT "place_facts_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_blocks" ADD CONSTRAINT "story_blocks_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trail_stops" ADD CONSTRAINT "trail_stops_trail_id_trails_id_fk" FOREIGN KEY ("trail_id") REFERENCES "public"."trails"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trail_stops" ADD CONSTRAINT "trail_stops_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_legs" ADD CONSTRAINT "travel_legs_from_place_id_places_id_fk" FOREIGN KEY ("from_place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "travel_legs" ADD CONSTRAINT "travel_legs_to_place_id_places_id_fk" FOREIGN KEY ("to_place_id") REFERENCES "public"."places"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_sessions_expiry_idx" ON "guest_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "place_facts_location_idx" ON "place_facts" USING gist ("location");--> statement-breakpoint
CREATE INDEX "places_district_kind_idx" ON "places" USING btree ("district_key","kind");