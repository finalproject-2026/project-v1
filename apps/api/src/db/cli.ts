import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { importWorkbook } from "../workbook/import";

async function run(args: string[]) {
  const [command, mode, directory] = args;
  if (!(command === "migrate" && args.length === 1)
    && !(command === "import" && args.length === 3 && (mode === "--dry-run" || mode === "--apply"))) {
    throw new Error("Use pnpm db:migrate or pnpm workbook:import <--dry-run|--apply> <directory>.");
  }

  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the project database connection string.");
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

  try {
    const db = drizzle(pool);
    if (command === "migrate") {
      await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle/", import.meta.url)) });
      console.log("Database migrations are up to date.");
      return;
    }

    const { changes, issues } = await importWorkbook(
      db,
      resolve(process.env.INIT_CWD ?? process.cwd(), directory),
      mode === "--apply" ? "apply" : "dry-run",
    );

    if (issues.length) {
      for (const issue of issues) {
        const location = issue.row ? `${issue.tab}.csv:${issue.row}` : `stored ${issue.tab}`;
        console.error(`${location}:${issue.field} — ${issue.message}`);
      }
      process.exitCode = 1;
      return;
    }
    for (const { tab, row, id, action } of changes) {
      console.log(`${tab}.csv:${row} ${action} ${id}`);
    }
    console.log(mode === "--apply" ? "Workbook applied." : "Dry run complete. No rows written.");
  } finally {
    await pool.end();
  }
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  const cause = error instanceof Error ? error.cause : undefined;
  const detail = cause instanceof Error && "code" in cause ? ` (database code ${cause.code})` : "";
  console.error(`${(error as Error).message}${detail}`);
  process.exitCode = 1;
}
