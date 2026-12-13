// Inputs are Natural Earth 50m admin_0_countries (ADMIN, ISO_A3) and 10m
// geography_marine_polys (name, scalerank), clipped to 45,-12,120,50 in WGS84.
const fs = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");
const maps = path.resolve(__dirname, "../../web/public/maps");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const neighbours = new Set(["AFG", "PAK", "CHN", "NPL", "BTN", "BGD", "MMR", "LKA", "MDV"]);
const seas = new Set(["INDIAN OCEAN", "Arabian Sea", "Bay of Bengal", "Andaman Sea", "Laccadive Sea",
  "Gulf of Kutch", "Gulf of Khambhät", "Gulf of Mannar", "Palk Strait"]);

async function build() {
  const [, , countryFile, seaFile] = process.argv;
  const countries = read(countryFile).features.filter(f => f.properties.ISO_A3 !== "IND");
  const regions = countries.map(f => ({ kind: "land", name: neighbours.has(f.properties.ISO_A3) ? f.properties.ADMIN : null,
    rank: 0, geometry: f.geometry }));
  for (const { properties: p, geometry } of read(seaFile).features) {
    if (seas.has(p.name)) regions.push({ kind: "sea", name: p.name === "INDIAN OCEAN" ? "Indian Ocean" : p.name,
      rank: p.scalerank, geometry });
  }
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    // Erase the project's national outline after simplifying the context.
    // This preserves India's existing coastline and political boundary.
    const { rows } = await db.query(`
      WITH india AS (SELECT ST_MakeValid(ST_GeomFromGeoJSON($2)) AS geom),
      shapes AS (
        SELECT kind, name, rank, ST_SimplifyPreserveTopology(ST_MakeValid(ST_GeomFromGeoJSON(geometry)), 0.008) AS geom
        FROM jsonb_to_recordset($1) AS f(kind text, name text, rank int, geometry jsonb)
      ), clipped AS (
        SELECT kind, name, rank, ST_CollectionExtract(ST_Difference(s.geom, india.geom), 3) AS geom
        FROM shapes s CROSS JOIN india
      )
      SELECT kind, name, rank, ST_AsGeoJSON(clipped.geom, 6)::json AS geometry,
        ST_AsGeoJSON(ST_PointOnSurface(main.geom), 6)::json AS anchor
      FROM clipped CROSS JOIN LATERAL (
        SELECT d.geom FROM ST_Dump(clipped.geom) d ORDER BY ST_Area(d.geom) DESC LIMIT 1
      ) main WHERE NOT ST_IsEmpty(clipped.geom)
      ORDER BY kind DESC, rank ASC, name
    `, [JSON.stringify(regions), JSON.stringify(read(path.join(maps, "india-outline.geojson")).geometry)]);
    const features = rows.map(({ kind, name, rank, geometry, anchor }) => ({
      type: "Feature", properties: { kind, name, rank, anchor: anchor.coordinates }, geometry,
    }));
    if (features.filter(f => f.properties.kind === "land" && f.properties.name).length !== neighbours.size)
      throw new Error("Missing named neighbour");
    fs.writeFileSync(path.join(maps, "india-context.geojson"), JSON.stringify({ type: "FeatureCollection", features }) + "\n");
    console.log("Wrote", features.length, "context regions");
  } finally { await db.end(); }
}
build().catch(error => { console.error(error.message); process.exitCode = 1; });
