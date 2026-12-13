type Polygon = { type: "Polygon"; coordinates: number[][][] };
type MultiPolygon = { type: "MultiPolygon"; coordinates: number[][][][] };

export type Outline = {
  type: "Feature";
  properties: { source: string };
  geometry: Polygon | MultiPolygon;
};

export function createOutlineCheck(outline: Pick<Outline, "geometry">) {
  const { geometry } = outline;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const regions = polygons.map(([outer, ...holes]) => {
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const [longitude, latitude] of outer) {
      west = Math.min(west, longitude);
      east = Math.max(east, longitude);
      south = Math.min(south, latitude);
      north = Math.max(north, latitude);
    }
    return { outer, holes, west, south, east, north };
  });
  return (longitude: number, latitude: number) => regions.some(({ outer, holes, west, south, east, north }) =>
    longitude >= west && longitude <= east && latitude >= south && latitude <= north &&
    inRing(outer, longitude, latitude) && !holes.some((hole) => inRing(hole, longitude, latitude)));
}

function inRing(ring: number[][], longitude: number, latitude: number) {
  let inside = false;
  for (let index = 1; index < ring.length; index++) {
    const [previousLongitude, previousLatitude] = ring[index - 1];
    const [nextLongitude, nextLatitude] = ring[index];
    if ((previousLatitude > latitude) === (nextLatitude > latitude)) continue;
    const crossing = previousLongitude +
      (nextLongitude - previousLongitude) * (latitude - previousLatitude) / (nextLatitude - previousLatitude);
    if (longitude < crossing) inside = !inside;
  }
  return inside;
}
