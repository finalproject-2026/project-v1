import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { placeValues, legValues } from "@guide/shared/workbook";
import { optionsSchema, type Source } from "@guide/shared/planner";

type Claim<T> = { value: T; source: Source };
type Fact = Claim<unknown> & { key: string; scope: string };
type Place = { id: string; kind: string; facts: Fact[] };
type Leg = { from: string; to: string; facts: Fact[] };
type CatalogRows = { places: Place[]; legs: Leg[] };

function claims<T>(facts: Fact[], key: string, schema: { parse(value: unknown): T }): Claim<T>[] {
  return facts.filter(fact => fact.key === key).map(fact => ({
    value: schema.parse(fact.value), source: fact.source,
  }));
}

export function planningCatalog({ places, legs }: CatalogRows) {
  const destinations = places.flatMap(({ id, kind, facts }) => {
    const defaults = facts.filter(fact => fact.scope === "default");
    const name = claims(defaults, "name", placeValues.name)[0];
    if (!name) return [];
    return [{
      id, kind, name: name.value, source: name.source,
      entrance: claims(defaults, "entrance_coordinates", placeValues.entrance_coordinates).at(0) ?? null,
      category: claims(defaults, "category", placeValues.category).at(0)?.value ?? null,
      fees: claims(facts, "fee", placeValues.fee),
      hours: claims(facts, "opening_hours", placeValues.opening_hours),
      lastEntry: claims(facts, "last_entry", placeValues.last_entry),
      closedDays: claims(facts, "weekly_closed_days", placeValues.weekly_closed_days),
      closures: claims(facts, "closed_dates", placeValues.closed_dates),
      windows: claims(facts, "preferred_visit_window", placeValues.preferred_visit_window),
      duration: claims(facts, "visit_duration_minutes", placeValues.visit_duration_minutes),
    }];
  });
  const spots = destinations.filter(p => p.kind === "spot");
  const origins = destinations.filter(p => p.entrance);
  const routes = legs.map(({ from, to, facts }) => ({
    from, to,
    times: claims(facts, "road_minutes", legValues.road_minutes),
    fees: claims(facts, "transport_fee", legValues.transport_fee),
  }));
  const fees = [...spots, ...routes].flatMap(p => p.fees);
  const classes = fees.map(f => f.value.visitor_class).filter(name => name !== "all");
  const categories = spots.flatMap(p => p.category ? [p.category] : []);
  const options = optionsSchema.parse({
    origins, categories: [...new Set(categories)].sort(),
    classes: [...new Set(["adult", "child", ...classes])].sort(),
  });
  return { spots, routes, options };
}

export type PlanningCatalog = ReturnType<typeof planningCatalog>;
export type Destination = PlanningCatalog["spots"][number];

// Read both sides of a route from one snapshot, including during workbook updates.
export function createPlanningCatalog(db: PgDatabase<PgQueryResultHKT>) {
  const facts = sql`jsonb_agg(jsonb_build_object(
    'key', fact_key, 'scope', scope, 'value', value,
    'source', jsonb_build_object('label', source_label, 'url', source_url, 'verifiedAt', verified_at)
  ) ORDER BY fact_key, scope)`;
  return async () => {
    const result = await db.execute(sql`
      SELECT
        COALESCE((SELECT jsonb_agg(p ORDER BY p.id) FROM (
          SELECT place.id, place.kind, ${facts} AS facts
          FROM places place JOIN place_facts f ON place.id = f.place_id
          WHERE place.district_key = 'chandrapur' AND f.value IS NOT NULL
            AND (place.kind <> 'spot' OR EXISTS (SELECT 1 FROM published_spots s WHERE s.id = place.id))
          GROUP BY place.id
        ) p), '[]'::jsonb) AS places,
        COALESCE((SELECT jsonb_agg(l) FROM (
          SELECT leg.from_place_id AS "from", leg.to_place_id AS "to", ${facts} AS facts
          FROM travel_legs leg JOIN leg_facts f ON leg.id = f.leg_id
          WHERE leg.mode = 'car' AND f.value IS NOT NULL GROUP BY leg.id
        ) l), '[]'::jsonb) AS legs
    `) as { rows: CatalogRows[] };
    return planningCatalog(result.rows[0]);
  };
}
