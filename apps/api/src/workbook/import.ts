import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { workbookHeaders, type WorkbookTab } from "@guide/shared/workbook";
import { readWorkbook, type WorkbookIssue } from "./read";

type CatalogRow = { id: string } & Record<string, unknown>;
type CatalogRows = Record<WorkbookTab, Map<string, CatalogRow>>;
type ImportMode = "dry-run" | "apply";
type Change = { tab: WorkbookTab; row: number; id: string; action: "add" | "update" | "clear" | "unchanged" };

const tabs = Object.keys(workbookHeaders) as WorkbookTab[];
const identifiers = tabs.map((tab) => sql.identifier(tab));
const uniqueFields = {
  place_facts: ["place_id", "fact_key", "scope"],
  story_blocks: ["place_id", "locale", "position"],
  travel_legs: ["from_place_id", "to_place_id", "mode"],
  leg_facts: ["leg_id", "fact_key", "scope"],
  trail_stops: ["trail_id", "position"],
} as const;

type CatalogDatabase = PgDatabase<PgQueryResultHKT>;

function writableColumns(tab: WorkbookTab) {
  return workbookHeaders[tab].filter((field) => field !== "action");
}

async function readCatalog(db: CatalogDatabase): Promise<CatalogRows> {
  const entries = [];
  for (const tab of tabs) {
    const result = await db.execute(sql`
      SELECT to_jsonb(record) - 'location' AS data FROM ${sql.identifier(tab)} AS record
    `) as { rows: { data: CatalogRow }[] };
    entries.push([tab, new Map(result.rows.map(({ data }) => [data.id, data]))] as const);
  }
  return Object.fromEntries(entries) as CatalogRows;
}

async function writeRow(db: CatalogDatabase, tab: WorkbookTab, data: CatalogRow) {
  const table = sql.identifier(tab);
  const columns = writableColumns(tab).map((field) => sql.identifier(field));
  const columnList = sql.join(columns, sql`, `);
  const updates = sql.join(columns.slice(1).map((column) => sql`${column} = excluded.${column}`), sql`, `);
  await db.execute(sql`
    INSERT INTO ${table} (${columnList})
    SELECT ${columnList} FROM jsonb_populate_record(NULL::${table}, ${JSON.stringify(data)}::jsonb)
    ON CONFLICT (id) DO UPDATE SET ${updates}
  `);
}

function validateCatalog(
  catalog: CatalogRows,
  report: (tab: WorkbookTab, id: string, field: string, message: string) => void,
) {
  for (const [tab, fields] of Object.entries(uniqueFields) as [keyof typeof uniqueFields, readonly string[]][]) {
    const seen = new Map<string, string>();
    for (const row of catalog[tab].values()) {
      const scope = JSON.stringify(fields.map((field) => row[field]));
      const prior = seen.get(scope);
      if (prior) {
        report(tab, row.id, fields.at(-1)!, `Duplicates the scope of ${prior}.`);
        report(tab, prior, fields.at(-1)!, `Duplicates the scope of ${row.id}.`);
      } else {
        seen.set(scope, row.id);
      }
    }
  }

  const relations = [
    ["place_facts", "place_id", "places"],
    ["story_blocks", "place_id", "places"],
    ["travel_legs", "from_place_id", "places"],
    ["travel_legs", "to_place_id", "places"],
    ["leg_facts", "leg_id", "travel_legs"],
    ["photos", "place_id", "places"],
    ["trail_stops", "trail_id", "trails"],
    ["trail_stops", "place_id", "places"],
  ] as const;
  for (const [tab, field, target] of relations) {
    for (const row of catalog[tab].values()) {
      if (!catalog[target].has(String(row[field]))) {
        report(tab, row.id, field, `Unknown ${target} ID ${row[field]}.`);
      }
    }
  }

  for (const fact of catalog.place_facts.values()) {
    if (fact.value === null) continue;
    if (["nearest_bus_stand", "nearest_railway_station", "nearest_airport"].includes(String(fact.fact_key))) {
      const kind = String(fact.fact_key).slice("nearest_".length);
      if (catalog.places.get(String(fact.value))?.kind !== kind) {
        report("place_facts", fact.id, "value", `Use the ID of a place with kind ${kind}.`);
      }
    }
    if (["name", "entrance_coordinates", "site_coordinates"].includes(String(fact.fact_key)) && fact.scope !== "default") {
      report("place_facts", fact.id, "scope", "Use default for the public name or entrance.");
    }
  }

  for (const stop of catalog.trail_stops.values()) {
    if (catalog.places.get(String(stop.place_id))?.kind !== "spot") {
      report("trail_stops", stop.id, "place_id", "Use a place with kind spot.");
    }
    for (const chapter of stop.story_block_ids as string[]) {
      if (catalog.story_blocks.get(chapter)?.place_id !== stop.place_id) {
        report("trail_stops", stop.id, "story_block_ids", `Story block ${chapter} must belong to this stop's place.`);
      }
    }
  }
}

export async function importWorkbook(db: CatalogDatabase, directory: string, mode: ImportMode) {
  const workbook = await readWorkbook(directory);
  const issues = workbook.flatMap((tab) => tab.issues);
  const changes: Change[] = [];
  if (issues.length || workbook.every(({ rows }) => rows.length === 0)) return { issues, changes };

  return db.transaction(async (transaction) => {
    if (mode === "dry-run") {
      await transaction.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    } else {
      await transaction.execute(sql`LOCK TABLE ${sql.join(identifiers, sql`, `)} IN SHARE ROW EXCLUSIVE MODE`);
    }

    const catalog = await readCatalog(transaction);
    const rowNumbers = new Map<string, number>();
    const report = (tab: WorkbookTab, id: string, field: string, message: string) => {
      issues.push({ tab, row: rowNumbers.get(`${tab}/${id}`) ?? 0, field, message: `${id}: ${message}` } satisfies WorkbookIssue);
    };

    for (const { tab, rows } of workbook) {
      for (const { row, data } of rows) {
        const { id } = data;
        rowNumbers.set(`${tab}/${id}`, row);
        const before = catalog[tab].get(id);
        const after = { ...data } as CatalogRow;
        delete after.action;
        let action: Change["action"] = before ? "update" : "add";

        if ("action" in data) {
          if (data.action === "clear") {
            if (before && uniqueFields[tab as "place_facts" | "leg_facts"].some((field) => before[field] !== after[field])) {
              report(tab, id, "action", "A clear must use the existing subject, fact key and scope.");
              continue;
            }
            action = before && before.value !== null ? "clear" : "unchanged";
            after.source_label = null;
            after.source_url = null;
            after.verified_at = null;
            after.verified_by = null;
            after.observed_on = null;
          } else if (before && data.value === null) {
            action = "unchanged";
          }
        }
        if (isDeepStrictEqual(before, after)) action = "unchanged";
        if (action !== "unchanged") catalog[tab].set(id, after);
        changes.push({ tab, row, id, action });
      }
    }
    validateCatalog(catalog, report);
    if (issues.length) return { issues, changes: [] };

    if (mode === "apply") {
      await transaction.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
      for (const change of changes) {
        if (change.action === "unchanged") continue;
        try {
          await writeRow(transaction, change.tab, catalog[change.tab].get(change.id)!);
        } catch (error) {
          throw new Error(`${change.tab}.csv:${change.row}: ${change.id} could not be written; the batch was rolled back.`, { cause: error });
        }
      }
    }
    return { issues, changes };
  });
}
