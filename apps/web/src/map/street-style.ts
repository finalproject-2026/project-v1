import type { ExpressionSpecification, FillLayerSpecification, ImageSourceSpecification, LineLayerSpecification, SymbolLayerSpecification } from "maplibre-gl";

type StreetLayer = FillLayerSpecification | LineLayerSpecification | SymbolLayerSpecification;

export function streetVisibility(layer: StreetLayer, revealZoom: number) {
  const start = Math.max(revealZoom, layer.minzoom ?? 0);
  const opacity: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], start, 0, start + 0.3, 1];
  const property = layer.type === "symbol" ? "text-opacity" : layer.type === "fill" ? "fill-opacity" : "line-opacity";
  // MapLibre can load and lay out the real street features on approach, ahead of the fade.
  return { minzoom: Math.max(0, start - 1), property, opacity } as const;
}

export const streetTilePath = "/maps/streets/{z}/{x}/{y}.pbf";

// Same Web Mercator bounds as the bundled 5 × 5 square at zoom 14.
export const cityPreviewCorners: ImageSourceSpecification["coordinates"] = [
  [79.25537109375, 19.99399846949], [79.365234375, 19.99399846949],
  [79.365234375, 19.890723024], [79.25537109375, 19.890723024],
];

export function previewOpacity(zoom: number): ExpressionSpecification {
  return ["interpolate", ["linear"], ["zoom"], zoom - 0.05, 0, zoom + 0.05, 0.85,
    Math.max(14.4, zoom + 0.5), 0.85, Math.max(15, zoom + 1.1), 0];
}

const majorRoad: ExpressionSpecification = ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary"]]];
const mappedName: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name"], ""];

function lakeLabel(geometry: "Point" | "LineString"): SymbolLayerSpecification {
  return {
    id: geometry === "Point" ? "lake-names" : "lake-names-along-water",
    type: "symbol", source: "streets", "source-layer": "water_name",
    filter: ["all", ["==", ["geometry-type"], geometry], ["==", ["get", "class"], "lake"], ["!=", mappedName, ""]],
    layout: { "symbol-placement": geometry === "Point" ? "point" : "line",
      "symbol-spacing": 450, "text-field": mappedName, "text-font": ["sans-serif"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 9, 11, 15, 14], "text-padding": 4 },
    paint: { "text-color": "#265f79", "text-halo-color": "#edf7fa", "text-halo-width": 1.5 },
  };
}

export const highwayShieldId = "highway-shield";

export function highwayShield() {
  const canvas = document.createElement("canvas");
  canvas.width = 52;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff2ca";
  ctx.strokeStyle = "#a1874c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, 50, 30, 6);
  ctx.fill();
  ctx.stroke();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
const roadWidth: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"],
  6, ["case", majorRoad, 0.85, 0.3],
  12, ["case", majorRoad, 3, 1.3],
  16, ["case", majorRoad, 9, 5],
  19, ["case", majorRoad, 18, 11],
];
const roadFilter: ExpressionSpecification = ["all",
  ["==", ["geometry-type"], "LineString"],
  ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track", "path", "busway"]]],
];

export const streetLayers: StreetLayer[] = [
  {
    id: "greenspace", type: "fill", source: "streets", "source-layer": "landcover", minzoom: 6,
    filter: ["in", ["get", "class"], ["literal", ["wood", "grass", "farmland"]]],
    paint: { "fill-color": ["match", ["get", "class"], "wood", "#b9d2ae", "grass", "#d0dfb9", "#e4e6cc"] },
  },
  {
    id: "lakes", type: "fill", source: "streets", "source-layer": "water", minzoom: 6,
    paint: { "fill-color": "#9dcbdc" },
  },
  {
    id: "rivers", type: "line", source: "streets", "source-layer": "waterway", minzoom: 8,
    paint: { "line-color": "#94c5d7", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.8, 16, 3] },
  },
  {
    id: "buildings", type: "fill", source: "streets", "source-layer": "building", minzoom: 14,
    paint: { "fill-color": "#dfd8cc", "fill-outline-color": "#d0c7b9" },
  },
  {
    id: "road-edges", type: "line", source: "streets", "source-layer": "transportation", minzoom: 6,
    filter: roadFilter, layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ["case", majorRoad, "#cbab77", "#c2bcae"],
      "line-width": roadWidth, "line-gap-width": 0, "line-blur": 0.4 },
  },
  {
    id: "road-surfaces", type: "line", source: "streets", "source-layer": "transportation", minzoom: 6,
    filter: roadFilter, layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ["case", majorRoad, "#ffe3aa", "#fffcf7"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 6, ["case", majorRoad, 0.55, 0.2],
        12, ["case", majorRoad, 2, 0.7], 16, ["case", majorRoad, 7, 3.6], 19, ["case", majorRoad, 15, 9]] },
  },
  {
    id: "rail-lines", type: "line", source: "streets", "source-layer": "transportation", minzoom: 11,
    filter: ["==", ["get", "class"], "rail"],
    paint: { "line-color": "#a5a19b", "line-width": 1, "line-dasharray": [3, 2] },
  },
  {
    id: "street-names", type: "symbol", source: "streets", "source-layer": "transportation_name", minzoom: 12,
    filter: ["all", roadFilter, ["!=", mappedName, ""], ["!=", mappedName, ["get", "ref"]]],
    layout: { "symbol-placement": "line", "symbol-spacing": 290,
      "text-field": mappedName,
      "text-font": ["sans-serif"], "text-size": 11, "text-padding": 5 },
    paint: { "text-color": "#585349", "text-halo-color": "#fffdf7", "text-halo-width": 1.6 },
  },
  lakeLabel("LineString"),
  lakeLabel("Point"),
  {
    id: "locality-names", type: "symbol", source: "streets", "source-layer": "place",
    filter: ["all", ["!=", mappedName, ""], ["step", ["zoom"],
      ["in", ["get", "class"], ["literal", ["city", "town", "village"]]],
      13, ["in", ["get", "class"], ["literal", ["city", "town", "village", "suburb", "quarter", "neighbourhood", "hamlet"]]]]],
    layout: { "text-field": mappedName, "text-font": ["sans-serif"],
      "text-size": ["match", ["get", "class"], "city", 16, "town", 14, 12],
      "symbol-sort-key": ["coalesce", ["get", "rank"], 99], "text-padding": 6, "text-max-width": 12 },
    paint: { "text-color": "#424f4b", "text-halo-color": "#fffdf7", "text-halo-width": 1.8 },
  },
  {
    id: "highway-refs", type: "symbol", source: "streets", "source-layer": "transportation_name",
    filter: ["all", majorRoad, ["==", ["geometry-type"], "LineString"], ["!=", ["coalesce", ["get", "ref"], ""], ""]],
    layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": ["get", "ref"],
      "text-font": ["sans-serif"], "text-size": 11, "text-rotation-alignment": "viewport",
      "icon-image": highwayShieldId, "icon-text-fit": "both", "icon-text-fit-padding": [2, 4, 2, 4],
      "icon-rotation-alignment": "viewport", "icon-padding": 4 },
  },
];
