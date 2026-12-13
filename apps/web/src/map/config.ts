import type { LngLatBoundsLike } from "maplibre-gl";

type Bounds = [[number, number], [number, number]];

// The national extent encloses the checked Survey of India outline.
// The inner views use rounded state and district extents for navigation.
export const mapAreas = {
  india: { bounds: [[68.1, 6.5], [97.5, 37.2]] as Bounds },
  maharashtra: { bounds: [[72.6, 15.5], [81, 22.1]] as Bounds },
  chandrapur: { bounds: [[78.7, 19.4], [80.1, 20.8]] as Bounds },
};

export type MapArea = keyof typeof mapAreas;
export const defaultArea: MapArea = "india";
export const cameraPadding = 18;
export const streetAltitudeMetres = 100_000;

// At zero pitch, the ground span is twice the altitude times tan(half the vertical field of view).
export function streetRevealZoom(height: number, latitude: number, fieldOfView: number) {
  const groundHeight = 2 * streetAltitudeMetres * Math.tan(fieldOfView * Math.PI / 360);
  const circumference = 40_075_017 * Math.cos(latitude * Math.PI / 180);
  return Math.log2(circumference * Math.max(1, height) / (512 * groundHeight));
}
const geographicMargin = 2;
function mercatorDegrees(latitude: number) {
  return Math.log(Math.tan(Math.PI / 4 + latitude * Math.PI / 360)) * 180 / Math.PI;
}

function latitudeFromMercator(degrees: number) {
  return Math.atan(Math.sinh(degrees * Math.PI / 180)) * 180 / Math.PI;
}

// maxBounds constrains the edges of the canvas. Include the full viewport at the India fit
// zoom so wide or tall screens can show the whole country. The outline constrains the center.
export function indiaMaxBounds(width: number, height: number): LngLatBoundsLike {
  const [[west, south], [east, north]] = mapAreas.india.bounds;
  const top = mercatorDegrees(north);
  const bottom = mercatorDegrees(south);
  const unitsPerPixel = Math.max((east - west) / Math.max(1, width - 2 * cameraPadding),
    (top - bottom) / Math.max(1, height - 2 * cameraPadding));
  const cx = (east + west) / 2;
  const cy = (top + bottom) / 2;
  const halfWidth = width * unitsPerPixel / 2 + geographicMargin;
  const halfHeight = height * unitsPerPixel / 2 + geographicMargin;
  return [
    [cx - halfWidth, latitudeFromMercator(cy - halfHeight)],
    [cx + halfWidth, latitudeFromMercator(cy + halfHeight)],
  ];
}

export const outlineUrl = "/maps/india-outline.geojson";
export const adminBoundariesUrl = "/maps/india-admin.geojson";
