import type { Marker as LibreMarker, Map as LibreMap } from "maplibre-gl";
import type { Outline } from "./outline";

type Region = Pick<Outline, "geometry" | "type"> & {
  properties: { kind: "land" | "sea"; name: string | null; rank: number; anchor: [number, number] };
};
const cell = 6; // Screen pixels per sample for placing one name in each visible area.
const mercatorY = (lat: number) => 180 / Math.PI * Math.asinh(Math.tan(lat * Math.PI / 180));

function regionPath(region: Region) {
  const path = new Path2D();
  const polygons = region.geometry.type === "Polygon" ? [region.geometry.coordinates] : region.geometry.coordinates;
  for (const polygon of polygons) for (const ring of polygon) {
    path.moveTo(ring[0][0], mercatorY(ring[0][1]));
    for (let i = 1; i < ring.length; i++) path.lineTo(ring[i][0], mercatorY(ring[i][1]));
    path.closePath();
  }
  return path;
}

// Cut the street mask from the displayed national outline, including islands.
export function outsideIndia(outline: Outline) {
  const india = outline.geometry.type === "Polygon" ? [outline.geometry.coordinates] : outline.geometry.coordinates;
  const frame = [[35, -25], [135, -25], [135, 65], [35, 65], [35, -25]];
  return { type: "Feature" as const, properties: {},
    geometry: { type: "MultiPolygon" as const, coordinates: [
      [frame, ...india.map(p => p[0])], ...india.flatMap(p => p.slice(1).map(hole => [hole])),
    ] } };
}

export async function addMapContext(map: LibreMap, Marker: typeof LibreMarker,
  signal: AbortSignal, onPlacement: () => void) {
  const response = await fetch("/maps/india-context.geojson", { signal });
  if (!response.ok) throw new Error("Map context unavailable");
  const data: { type: "FeatureCollection"; features: Region[] } = await response.json();
  if (signal.aborted) return;
  map.addSource("context-land", { type: "geojson", data: { ...data,
    features: data.features.filter(f => f.properties.kind === "land") } });
  const before = map.getLayer("district-lines") ? "district-lines" : "country-outline";
  map.addLayer({ id: "neighbouring-land", type: "fill", source: "context-land",
    paint: { "fill-color": "#e8e6de", "fill-antialias": false } }, before);

  const entries = data.features.map((feature, index) => {
    const { kind, name, rank, anchor } = feature.properties;
    const el = document.createElement("span");
    el.className = "map-context-name context-" + kind;
    el.textContent = name;
    if (name) el.setAttribute("aria-label", name);
    return { path: regionPath(feature), id: index + 1, kind, name, rank, anchor, el,
      marker: name ? new Marker({ element: el, subpixelPositioning: true }) : null };
  });
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const panel = map.getContainer().closest(".map-panel");
  let lastPlacement = "";

  function layout() {
    const rect = map.getContainer().getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const w = canvas.width = Math.ceil(rect.width / cell);
    const h = canvas.height = Math.ceil(rect.height / cell);
    const center = map.getCenter();
    const origin = map.project(center);
    const scale = 512 * 2 ** map.getZoom() / (360 * cell);
    ctx.setTransform(scale, 0, 0, -scale, origin.x / cell - scale * center.lng, origin.y / cell + scale * mercatorY(center.lat));
    // The source orders ocean, seas, then land. Smaller named seas take
    // precedence over the ocean when their text fits the available water.
    for (const entry of entries) {
      if (entry.rank >= 4 && map.getZoom() < 6) continue;
      ctx.fillStyle = `rgb(${entry.id * 4},0,0)`;
      ctx.fill(entry.path, "evenodd");
    }
    ctx.resetTransform();
    const pixels = ctx.getImageData(0, 0, w, h).data;
    function regionAt(x: number, y: number) {
      const i = 4 * (Math.floor(y / cell) * w + Math.floor(x / cell));
      return pixels[i + 3] === 255 ? pixels[i] / 4 : 0;
    }
    const occupied = Array.from(panel?.querySelectorAll(".map-zoom,.map-credit,.street-status") ?? [],
      el => el.getBoundingClientRect()).filter(b => b.width && b.height).map(b => ({
        left: b.left - rect.left - 3, right: b.right - rect.left + 3,
        top: b.top - rect.top - 2, bottom: b.bottom - rect.top + 2,
      }));
    const placed: string[] = [];
    for (const { id, kind, name, anchor, marker, el } of entries) {
      if (!marker || !name) continue;
      const preferred = map.project(anchor);
      const focusX = Math.max(rect.width * 0.22, Math.min(preferred.x, rect.width * 0.78));
      const focusY = Math.max(rect.height * 0.22, Math.min(preferred.y, rect.height * 0.78));
      const font = kind === "sea" ? "italic 13px Georgia" : "600 11px Arial";
      ctx.font = font;
      let half = Math.ceil(ctx.measureText(name).width / 2) + 3;
      let height = 9;
      let lines = name;
      let best: { x: number; y: number; score: number } | undefined;
      function candidate(x: number, y: number, island = false) {
        if (x < half + 2 || x + half + 2 > rect.width || y < height + 2 || y + height + 2 > rect.height) return;
        if (!island && regionAt(x, y) !== id) return;
        if (occupied.some(b => x + half > b.left && x - half < b.right && y + height > b.top && y - height < b.bottom)) return;
        let coverage = 0;
        for (const dx of [-half, 0, half]) for (const dy of [2 - height, 0, height - 2]) {
          if (regionAt(x + dx, y + dy) === id) coverage++;
        }
        if (kind === "sea" && coverage < 8) return;
        const clearance = Math.min(x - half, rect.width - x - half, y, rect.height - y, 32);
        const score = 32 * coverage + clearance - Math.hypot(x - focusX, y - focusY) * 0.12;
        if (!best || score > best.score) best = { x, y, score };
      }
      // A small island may be narrower than one sample. Its sourced
      // point-on-surface is still a valid position for a country name.
      function findPosition() {
        candidate(preferred.x, preferred.y, kind === "land");
        for (let y = cell / 2; y < rect.height; y += cell) {
          for (let x = cell / 2; x < rect.width; x += cell) {
            if (regionAt(x, y) === id) candidate(x, y);
          }
        }
      }
      findPosition();
      if (!best && kind === "sea" && name.includes(" ")) {
        const split = name.lastIndexOf(" ");
        lines = name.slice(0, split) + "\n" + name.slice(split + 1);
        half = Math.ceil(Math.max(...lines.split("\n").map(line => ctx.measureText(line).width)) / 2) + 2;
        height = 16;
        findPosition();
      }
      if (!best) { marker.remove(); continue; }
      const { x, y } = best;
      if (el.textContent !== lines) el.textContent = lines;
      marker.setLngLat(map.unproject([x, y]));
      if (!el.isConnected) marker.addTo(map);
      placed.push([id, x, y, height].join(","));
      occupied.push({ left: x - half - 3, right: x + half + 3, top: y - height - 2, bottom: y + height + 2 });
    }
    const placement = placed.join("|");
    if (placement !== lastPlacement) {
      lastPlacement = placement;
      onPlacement();
    }
  }
  let pending = 0;
  function schedule() {
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; layout(); });
  }
  map.on("moveend", schedule);
  map.on("resize", schedule);
  map.on("idle", schedule);
  // The attribution and zoom controls mount when the catalog map is ready.
  const sizes = new ResizeObserver(schedule);
  function observeControls() {
    for (const el of panel?.querySelectorAll(".map-credit,.map-zoom,.street-status") ?? []) sizes.observe(el);
    schedule();
  }
  const controls = new MutationObserver(observeControls);
  if (panel) controls.observe(panel, { childList: true });
  observeControls();
  map.once("remove", () => {
    controls.disconnect();
    sizes.disconnect();
    cancelAnimationFrame(pending);
    for (const entry of entries) entry.marker?.remove();
  });
}
