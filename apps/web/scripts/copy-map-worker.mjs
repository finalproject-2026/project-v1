import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const directory = new URL("../public/maps/", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(
  require.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs"),
  new URL("maplibre-worker.mjs", directory),
);
