import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { buildApp } from "./app";
import { createSpotCatalog } from "./catalog/store";
import { createNarrator } from "./catalog/narration";
import { createPlanningCatalog } from "./planner/catalog";

const localEnvironment = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(localEnvironment)) loadEnvFile(localEnvironment);

const pool = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5_000 })
  : null;
const db = pool && drizzle(pool);
const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
const narrate = apiKey ? createNarrator(apiKey, process.env.ELEVENLABS_VOICE_ID?.trim() || undefined) : undefined;
const app = db ? buildApp(createSpotCatalog(db), createPlanningCatalog(db), undefined, narrate) : buildApp();
if (pool) app.addHook("onClose", async () => pool.end());
const address = await app.listen({
  host: "127.0.0.1",
  port: Number(process.env.API_PORT ?? 3001),
});
console.log(`API listening at ${address}`);
