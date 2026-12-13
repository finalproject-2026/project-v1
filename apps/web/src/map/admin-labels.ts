import { createOutlineCheck, type Outline } from "./outline";

type Region = Pick<Outline, "type" | "geometry"> & { properties: { name: string; level: string } };

function ringArea(ring: number[][]) {
  let area = 0;
  for (let i = 1; i < ring.length; i++) {
    area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  }
  return Math.abs(area);
}

function projectLatitude(latitude: number) {
  return Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI;
}

function unprojectLatitude(y: number) {
  return Math.atan(Math.sinh(y * Math.PI / 180)) * 180 / Math.PI;
}

function wrappedName(name: string, width: number) {
  const lines: string[] = [];
  for (const word of name.split(" ")) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + word.length + 1 <= width) lines[last] += " " + word;
    else lines.push(word);
  }
  return lines;
}

// Distance to a segment in a rectangle's coordinate system. Its nearest point occurs
// at an endpoint, an axis crossing, or where the absolute x and y distances coincide.
function rectangleClearance(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const candidates = [0, 1, -x1 / dx, -y1 / dy, (y1 - x1) / (dx - dy), (-y1 - x1) / (dx + dy)];
  let distance = Infinity;
  for (const t of candidates) {
    if (t >= 0 && t <= 1) distance = Math.min(distance, Math.max(Math.abs(x1 + t * dx), Math.abs(y1 + t * dy)));
  }
  return distance;
}

function stateLabel(region: Region, context: CanvasRenderingContext2D) {
  const name = region.properties.name.toLowerCase().replace(/\b[a-z]/g, letter => letter.toUpperCase())
    .replace(/\bAnd\b/g, "and");
  const polygons = region.geometry.type === "Polygon" ? [region.geometry.coordinates] : region.geometry.coordinates;
  const largest = polygons.reduce((largest, candidate) => ringArea(candidate[0]) > ringArea(largest[0]) ? candidate : largest);
  // District simplification left hairline gaps inside the merged state polygons.
  // Generalize sub-pixel holes for label placement while retaining substantial enclaves.
  const polygon = largest.filter((ring, i) => i === 0 || ringArea(ring) > ringArea(largest[0]) * 0.0001)
    .map(ring => ring.map(([x, y]) => [x, projectLatitude(y)]));
  const ys = polygon[0].map(point => point[1]);
  const south = Math.min(...ys);
  const north = Math.max(...ys);
  const positions: number[][] = [];
  const contains = createOutlineCheck(region);
  for (let row = 1; row < 20; row++) {
    const y = south + (north - south) * row / 20;
    const crossings: number[] = [];
    for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1];
      const [x2, y2] = ring[i];
      if ((y1 > y) !== (y2 > y)) crossings.push(x1 + (x2 - x1) * (y - y1) / (y2 - y1));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (const fraction of [0.5, 0.35, 0.65]) {
        const x = crossings[i] + (crossings[i + 1] - crossings[i]) * fraction;
        if (contains(x, unprojectLatitude(y))) positions.push([x, y]);
      }
    }
  }
  let best = { scale: 0, position: positions[0], lines: [name], width: 0, height: 0 };
  const measured = new Set<string>();
  for (const wrap of [14, 10, 20, 100]) {
    const lines = wrappedName(name, wrap);
    if (lines.length > 3 || measured.has(lines.join("\n"))) continue;
    measured.add(lines.join("\n"));
    // Reserve space for glyph variation, the halo and a margin inside the border.
    const width = Math.ceil(Math.max(...lines.map(line => context.measureText(line).width))) + 4;
    const height = lines.length * 12 + 2;
    const halfWidth = width * 360 / 1024;
    const halfHeight = height * 360 / 1024;
    for (const position of positions) {
      let scale = Infinity;
      for (const ring of polygon) {
        for (let i = 1; i < ring.length && scale > best.scale; i++) {
          scale = Math.min(scale, rectangleClearance(
            (ring[i - 1][0] - position[0]) / halfWidth, (ring[i - 1][1] - position[1]) / halfHeight,
            (ring[i][0] - position[0]) / halfWidth, (ring[i][1] - position[1]) / halfHeight));
        }
        if (scale <= best.scale) break;
      }
      if (scale > best.scale) best = { scale, position, lines, width, height };
    }
  }
  return {
    type: "Feature" as const,
    properties: { ...region.properties, label: best.lines.join("\n"), minZoom: Math.max(0, -Math.log2(best.scale)),
      labelWidth: best.width, labelHeight: best.height },
    geometry: { type: "Point" as const, coordinates: [best.position[0], unprojectLatitude(best.position[1])] },
  };
}

export type StateLabel = ReturnType<typeof stateLabel>;

export function stateLabelPoints(regions: Region[]) {
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "500 11px Arial";
  return regions.filter(region => region.properties.level === "state" && region.properties.name.trim())
    .map(region => stateLabel(region, context));
}
