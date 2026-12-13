const fs = require("node:fs");
const { Client } = require("pg");

const path = require("node:path");
const source = process.argv[2];
if (!source) throw new Error("Pass the Survey of India District_Boundary shapefile path without its extension.");
const output = path.resolve(__dirname, "../../web/public/maps");
const bytes = fs.readFileSync(source + ".shp");
const attrs = fs.readFileSync(source + ".dbf");
const headerLength = attrs.readUInt16LE(8);
const recordLength = attrs.readUInt16LE(10);
const fields = new Map();
let offset = 1; // Each DBF record starts with a deletion flag.
for (let i = 32; i < headerLength - 1; i += 32) {
  const name = attrs.toString("ascii", i, i + 11).replace(/\0.*$/, "");
  const width = attrs[i + 16];
  fields.set(name, { offset, width });
  offset += width;
}
function field(record, name) {
  const column = fields.get(name);
  if (!column) throw new Error("Missing DBF column " + name);
  return attrs.toString("utf8", record + column.offset, record + column.offset + column.width).trim();
}
const project = "+proj=lcc +lat_1=12.472944 +lat_2=35.172806 +lat_0=24 +lon_0=80 +x_0=4000000 +y_0=4000000 +datum=WGS84 +units=m +no_defs";

function simplify(points, tolerance) {
  const last = points.length - 1;
  const kept = new Set([0, last]);
  const stack = [[0, last]];
  while (stack.length) {
    const [start, end] = stack.pop();
    const [x, y] = points[start];
    const dx = points[end][0] - x;
    const dy = points[end][1] - y;
    const length = dx * dx + dy * dy;
    let farthest = -1;
    let distance = tolerance * tolerance;
    for (let index = start + 1; index < end; index++) {
      const px = points[index][0] - x;
      const py = points[index][1] - y;
      const along = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
      const squared = (px - along * dx) ** 2 + (py - along * dy) ** 2;
      if (squared > distance) {
        distance = squared;
        farthest = index;
      }
    }
    if (farthest !== -1) {
      kept.add(farthest);
      stack.push([start, farthest], [farthest, end]);
    }
  }
  return kept.size < 4 ? points : [...kept].sort((first, second) => first - second).map((i) => points[i]);
}

function inside(points, [x, y]) {
  let result = false;
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    if ((y1 > y) !== (y2 > y) && x < x1 + (x2 - x1) * (y - y1) / (y2 - y1)) result = !result;
  }
  return result;
}

const districts = [];
let index = 0;
for (let start = 100; start < bytes.length; index++) {
  const end = start + 8 + 2 * bytes.readInt32BE(start + 4);
  if (end > bytes.length || ![5, 15].includes(bytes.readInt32LE(start + 8))) throw new Error("Expected a district polygon");
  const address = headerLength + recordLength * index;
  const state = field(address, "STATE_UT");
  const district = field(address, "ROMANISED") || field(address, "DISTRICT");
  const tolerance = 350; // metres in the source Lambert projection, nationwide
  if (!state || !district) { start = end; continue; }
  const parts = bytes.readInt32LE(start + 44);
  const points = bytes.readInt32LE(start + 48);
  const firstPoint = start + 52 + 4 * parts;
  if (firstPoint + 16 * points > end) throw new Error("Invalid polygon record length");
  const shells = [];
  const holes = [];
  for (let part = 0; part < parts; part++) {
    const first = bytes.readInt32LE(start + 52 + 4 * part);
    const last = part + 1 === parts ? points : bytes.readInt32LE(start + 56 + 4 * part);
    const ring = [];
    let area = 0;
    for (let offset = firstPoint + 16 * first; offset < firstPoint + 16 * last; offset += 16) {
      const point = [bytes.readDoubleLE(offset), bytes.readDoubleLE(offset + 8)];
      const previous = ring.at(-1);
      if (previous) area += previous[0] * point[1] - previous[1] * point[0];
      ring.push(point);
    }
    if (area < 0) shells.push({ ring: simplify(ring, tolerance), area, holes: [] });
    else if (area > 0) holes.push(ring);
  }
  for (const hole of holes) {
    const shell = shells.filter(({ ring }) => inside(ring, hole[0])).sort((a, b) => b.area - a.area)[0];
    if (shell) shell.holes.push(simplify(hole, tolerance / 2));
  }
  const polygons = shells.map(({ ring, holes }) =>
    `(${[ring, ...holes].map((pair) => `(${pair.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join(",")})`).join(",")})`);
  if (polygons.length) districts.push({ state, district, shape: `MULTIPOLYGON(${polygons.join(",")})` });
  start = end;
}

(async () => {
  if (index !== attrs.readUInt32LE(4)) throw new Error("District records and attributes differ");
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  await db.connect();
  try {
    const { rows } = await db.query(`
      WITH district AS (
        SELECT state, district AS name, ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(shape)), 3) AS geom
        FROM jsonb_to_recordset($1::jsonb) AS item(state text, district text, shape text)
      ), projected AS (
        SELECT state, name, ST_ForcePolygonCCW(ST_Transform(geom, $2, 4326)) AS geom FROM district
      )
      SELECT state, name, ST_AsGeoJSON(projected.geom, 5)::json AS geometry,
        ST_AsGeoJSON(ST_PointOnSurface(main.geom), 6)::json AS anchor
      FROM projected
      CROSS JOIN LATERAL (
        SELECT part.geom FROM ST_Dump(projected.geom) AS part
        ORDER BY ST_Area(part.geom) DESC LIMIT 1
      ) AS main
      ORDER BY state, name
    `, [JSON.stringify(districts), project]);
    if (rows.length !== districts.length) throw new Error("Some named districts have no usable boundary");
    for (const [asset, field] of [["india-districts", "geometry"], ["india-district-labels", "anchor"]]) {
      const features = rows.map(row => ({
        type: "Feature", properties: { level: "district", state: row.state, name: row.name }, geometry: row[field],
      }));
      fs.writeFileSync(path.join(output, asset + ".geojson"), JSON.stringify({ type: "FeatureCollection", features }) + "\n");
    }
    console.log("Exported", rows.length, "districts in", new Set(rows.map(row => row.state)).size, "states and union territories.");
  } finally {
    await db.end();
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });

