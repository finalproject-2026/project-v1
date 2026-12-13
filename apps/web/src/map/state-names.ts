import type { Map as LibreMap } from "maplibre-gl";
import type { StateLabel } from "./admin-labels";

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
type Segment = { a: Point; b: Point };
const overlaps = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

function crosses({ a, b }: Segment, { a: c, b: d }: Segment) {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K) {
  return document.createElementNS("http://www.w3.org/2000/svg", tag);
}

export function showStateNames(map: LibreMap, states: StateLabel[], districtZoom: () => number,
  onLand: (lon: number, lat: number) => boolean) {
  const overlay = svg("svg");
  overlay.classList.add("state-names");
  overlay.setAttribute("role", "img");
  overlay.setAttribute("aria-label", "State and union territory names");
  map.getCanvasContainer().append(overlay);
  const entries = states.map(state => {
    const group = svg("g");
    group.dataset.state = state.properties.name;
    const line = svg("line");
    const dot = svg("circle");
    dot.setAttribute("r", "1.8");
    const label = svg("text");
    const lines = state.properties.label.split("\n");
    lines.forEach((word, i) => {
      const span = svg("tspan");
      span.textContent = word;
      span.setAttribute("x", "0");
      span.setAttribute("y", String((i - (lines.length - 1) / 2) * 12 + 3.8));
      label.append(span);
    });
    group.append(line, dot, label);
    overlay.append(group);
    return { state, group, line, dot, label, coords: state.geometry.coordinates as [number, number] };
  });
  let threshold = districtZoom();
  let markerSignature = "";

  function markerBoxes(): Box[] {
    return map.queryRenderedFeatures({ layers: ["clusters", "spots"] }).flatMap(feature => {
      if (feature.geometry.type !== "Point") return [];
      const [lng, lat] = feature.geometry.coordinates;
      const { x, y } = map.project([lng, lat]);
      const count = Number(feature.properties.point_count ?? 0);
      const radius = count >= 12 ? 19 : count >= 5 ? 15 : count > 0 ? 11 : 7;
      return [{ x, y, w: (radius + 4) * 2, h: (radius + 4) * 2 }];
    });
  }

  function position() {
    overlay.style.display = map.getZoom() < threshold ? "" : "none";
    if (overlay.style.display) return;
    for (const { group, coords } of entries) {
      const { x, y } = map.project(coords);
      group.setAttribute("transform", `translate(${x} ${y})`);
    }
  }

  function layout() {
    threshold = districtZoom();
    position();
    if (overlay.style.display) return;
    const frame = map.getContainer().getBoundingClientRect();
    const panel = overlay.closest(".map-panel");
    const occupied: Box[] = Array.from(panel?.querySelectorAll(".map-zoom, .map-credit, .map-context-name") ?? [], el => {
      const r = el.getBoundingClientRect();
      return { x: r.left - frame.left + r.width / 2, y: r.top - frame.top + r.height / 2, w: r.width + 6, h: r.height + 6 };
    });
    const markers = markerBoxes();
    markerSignature = JSON.stringify(markers);
    occupied.push(...markers);
    const fits = (box: Box) => box.x >= box.w / 2 + 2 && box.x <= frame.width - box.w / 2 - 2 &&
      box.y >= box.h / 2 + 2 && box.y <= frame.height - box.h / 2 - 2 && !occupied.some(b => overlaps(box, b));
    const visible = entries.flatMap(entry => {
      const { x, y } = map.project(entry.coords);
      entry.group.style.display = "none";
      if (x < 0 || y < 0 || x > frame.width || y > frame.height) return [];
      const { labelWidth: w, labelHeight: h, minZoom } = entry.state.properties;
      return [{ ...entry, anchor: { x, y }, box: { x, y, w, h }, minZoom }];
    }).sort((a, b) => a.minZoom - b.minZoom);

    function place(entry: typeof visible[number], box: Box, end?: Point) {
      const dx = box.x - entry.anchor.x, dy = box.y - entry.anchor.y;
      entry.group.style.display = "";
      entry.group.dataset.placement = end ? "callout" : "inside";
      entry.label.setAttribute("transform", `translate(${dx} ${dy}) scale(${box.w / entry.box.w})`);
      if (end) {
        entry.line.setAttribute("x2", String(end.x - entry.anchor.x));
        entry.line.setAttribute("y2", String(end.y - entry.anchor.y));
      }
      occupied.push(box);
    }

    const callouts = visible.filter(entry => {
      const scale = Math.min(1, 2 ** (map.getZoom() - entry.minZoom));
      const box = { ...entry.box, w: entry.box.w * scale, h: entry.box.h * scale };
      if (scale < 0.84 || !fits(box)) return true;
      place(entry, box);
      return false;
    });
    const leaders: Segment[] = [];
    const land = new Map<string, boolean>();
    function overLand(x: number, y: number) {
      const gx = Math.round(x / 8), gy = Math.round(y / 8);
      const key = gx + "," + gy;
      if (!land.has(key)) {
        const p = map.unproject([gx * 8, gy * 8]);
        land.set(key, onLand(p.lng, p.lat));
      }
      return land.get(key);
    }
    // Place the hardest (widest) callouts first. Prefer short leaders into clear
    // space and leave a small exclusion zone around every geographic anchor.
    occupied.push(...visible.map(({ anchor }) => ({ ...anchor, w: 5, h: 5 })));
    for (const entry of callouts.sort((a, b) => b.box.w - a.box.w)) {
      const { anchor, box } = entry;
      let best: { box: Box; end: Point; cost: number } | undefined;
      const limit = Math.hypot(frame.width, frame.height);
      for (let r = 12; r < Math.min(best?.cost ?? limit, limit); r += 8) {
        for (let step = 0; step < 32; step++) {
          const angle = step * Math.PI / 16;
          const candidate = { ...box, x: anchor.x + r * Math.cos(angle), y: anchor.y + r * Math.sin(angle) };
          if (!fits(candidate)) continue;
          const end = {
            x: Math.max(candidate.x - box.w / 2, Math.min(anchor.x, candidate.x + box.w / 2)),
            y: Math.max(candidate.y - box.h / 2, Math.min(anchor.y, candidate.y + box.h / 2)),
          };
          const segment = { a: anchor, b: end };
          let cost = r + (overLand(candidate.x, candidate.y) ? 65 : 0);
          for (const leader of leaders) if (crosses(segment, leader)) cost += 35;
          for (const b of occupied) {
            if (b.w <= 5) continue;
            if (crosses(segment, { a: { x: b.x - b.w / 2, y: b.y }, b: { x: b.x + b.w / 2, y: b.y } }) ||
                crosses(segment, { a: { x: b.x, y: b.y - b.h / 2 }, b: { x: b.x, y: b.y + b.h / 2 } })) cost += 60;
          }
          if (!best || cost < best.cost) best = { box: candidate, end, cost };
        }
      }
      if (best) {
        leaders.push({ a: anchor, b: best.end });
        place(entry, best.box, best.end);
      }
    }
  }
  // React mounts the controls after the map becomes ready, sometimes several
  // frames after the boundaries arrive. Reserve their actual rectangles then.
  const panel = overlay.closest(".map-panel");
  const controls = new MutationObserver(layout);
  if (panel) controls.observe(panel, { childList: true });
  layout();
  map.on("move", position);
  map.on("moveend", layout);
  map.on("resize", layout);
  map.on("idle", () => {
    if (map.getZoom() < threshold && JSON.stringify(markerBoxes()) !== markerSignature) layout();
  });
  map.once("remove", () => { controls.disconnect(); overlay.remove(); });
  return layout;
}
