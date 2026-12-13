"use client";

import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as LibreMap, StyleSpecification } from "maplibre-gl";
import { spotDetailSchema, spotListSchema, type Coordinates, type SpotDetail, type SpotMarker } from "@guide/shared/catalog";
import { adminBoundariesUrl, cameraPadding, defaultArea, indiaMaxBounds, mapAreas, outlineUrl, streetRevealZoom, type MapArea } from "./config";
import { createOutlineCheck, type Outline } from "./outline";
import { stateLabelPoints } from "./admin-labels";
import { showStateNames } from "./state-names";
import { addMapContext, outsideIndia } from "./map-context";
import { SpotSheet } from "./spot-sheet";
import { cityPreviewCorners, highwayShield, highwayShieldId, previewOpacity, streetLayers, streetTilePath, streetVisibility } from "./street-style";
import { formatDistance, NearbyControls, useNearby } from "./nearby";

const regionsSource = "regions";
const originSource = "nearby-origin";

function mapStyle(outline: Outline, revealZoom: number): StyleSpecification {
  return {
    version: 8,
    sources: {
      streets: { type: "vector", tiles: [window.location.origin + streetTilePath], maxzoom: 14 },
      india: { type: "geojson", data: outline, attribution: "Survey of India" },
      "outside-india": { type: "geojson", data: outsideIndia(outline) },
      spots: { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 45 },
      [originSource]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "water", type: "background", paint: { "background-color": "#dfeae4" } },
      { id: "country", type: "fill", source: "india", paint: { "fill-color": "#f3f0e7" } },
      ...streetLayers.map(layer => {
        const { minzoom, property, opacity } = streetVisibility(layer, revealZoom);
        return { ...layer, minzoom, paint: { ...layer.paint, [property]: opacity } };
      }),
      { id: "outside-water", type: "fill", source: "outside-india",
        paint: { "fill-color": "#d5e8ec", "fill-antialias": false } },
      { id: "country-outline", type: "line", source: "india", paint: { "line-color": "#536952", "line-width": 1.25 } },
      {
        id: "clusters", type: "circle", source: "spots", filter: ["has", "point_count"],
        paint: { "circle-color": "#316554", "circle-radius": ["step", ["get", "point_count"], 11, 5, 15, 12, 19], "circle-stroke-width": 3, "circle-stroke-color": "#fffdf4" },
      },
      {
        id: "spots", type: "circle", source: "spots", filter: ["!", ["has", "point_count"]],
        paint: { "circle-color": "#ad552f", "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": "#fffdf4" },
      },
      {
        id: "spot-names", type: "symbol", source: "spots", filter: ["!", ["has", "point_count"]],
        layout: { "text-field": ["get", "name"], "text-font": ["sans-serif"], "text-size": 14,
          "text-variable-anchor": ["top", "bottom", "left", "right"], "text-radial-offset": 0.9,
          "text-max-width": 11, "text-padding": 4 },
        paint: { "text-color": "#713918", "text-halo-color": "#fffdf7", "text-halo-width": 2 },
      },
      {
        id: originSource, type: "circle", source: originSource,
        paint: { "circle-color": "#245987", "circle-radius": 7, "circle-stroke-width": 3, "circle-stroke-color": "#fffdf4" },
      },
    ],
  };
}

function placeData(spots: SpotMarker[]) {
  return {
    type: "FeatureCollection" as const,
    features: spots.map((spot) => ({
      type: "Feature" as const,
      properties: { id: spot.id, name: spot.name },
      geometry: { type: "Point" as const, coordinates: [spot.coordinates.longitude, spot.coordinates.latitude] },
    })),
  };
}

type MapStatus = "loading" | "ready" | "unavailable";

export function SpotMap() {
  const slot = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const isInIndia = useRef<ReturnType<typeof createOutlineCheck> | null>(null);
  const pickPin = useRef<((coordinates: Coordinates) => void) | null>(null);

  const [status, setStatus] = useState<MapStatus>("loading");
  const [streetNotice, setStreetNotice] = useState("");
  const [regionCaption, setRegionCaption] = useState("");
  const [spots, setSpots] = useState<SpotMarker[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SpotDetail | null>(null);
  const [detailError, setDetailError] = useState(false);
  const nearby = useNearby(({ longitude, latitude }) => isInIndia.current?.(longitude, latitude));

  useEffect(() => {
    pickPin.current = nearby.placingPin ? nearby.placePin : null;
  }, [nearby.placingPin, nearby.placePin]);

  useEffect(() => {
    const host = container.current;
    const frame = slot.current;
    if (!host || !frame) return;
    const controller = new AbortController();
    let observer: ResizeObserver | undefined;

    async function setup() {
      const [{ LngLat, Map, Marker, setWorkerUrl }, response] = await Promise.all([
        import("maplibre-gl"),
        fetch(outlineUrl, { signal: controller.signal }),
      ]);
      if (!response.ok) throw new Error("Outline unavailable");
      const outline: Outline = await response.json();
      if (controller.signal.aborted) return;
      setWorkerUrl("/maps/maplibre-worker.mjs");
      const onLand = createOutlineCheck(outline);
      isInIndia.current = onLand;
      let home: ReturnType<LibreMap["cameraForBounds"]>;
      let revealZoom = 13;
      const instance = new Map({
        container: host!,
        style: mapStyle(outline, revealZoom),
        bounds: mapAreas[defaultArea].bounds,
        fitBoundsOptions: { padding: cameraPadding, duration: 0 },
        maxBounds: indiaMaxBounds(host!.clientWidth, host!.clientHeight),
        maxPitch: 0,
        trackResize: false,
        dragRotate: false,
        touchPitch: false,
        renderWorldCopies: false,
        attributionControl: false,
        transformCameraUpdate(camera) {
          if (home?.center && camera.zoom <= (home.zoom ?? 0) + 0.001) {
            return { center: LngLat.convert(home.center) };
          }
          if (!onLand(camera.center.lng, camera.center.lat)) {
            return { center: map.current?.getCenter() ?? camera.center };
          }
          return {};
        },
      });
      map.current = instance;
      instance.on("styleimagemissing", ({ id }) => {
        if (id === highwayShieldId && !instance.hasImage(id)) {
          instance.addImage(id, highwayShield(), { pixelRatio: 2, stretchX: [[9, 43]], stretchY: [[8, 24]] });
        }
      });
      function updateStreetThreshold() {
        // Round to a tenth so ordinary panning does not rebuild the style on each frame.
        const threshold = Math.round(streetRevealZoom(instance.getContainer().clientHeight,
          instance.getCenter().lat, instance.getVerticalFieldOfView()) * 10) / 10;
        if (!instance.getLayer("road-surfaces") || Math.abs(threshold - revealZoom) < 0.15) return;
        revealZoom = threshold;
        if (instance.getLayer("city-preview")) instance.setPaintProperty("city-preview", "raster-opacity", previewOpacity(threshold));
        for (const layer of streetLayers) {
          const { minzoom, property, opacity } = streetVisibility(layer, threshold);
          instance.setLayerZoomRange(layer.id, minzoom, 24);
          instance.setPaintProperty(layer.id, property, opacity);
          if (layer.id === "highway-refs") instance.setPaintProperty(layer.id, "icon-opacity", opacity);
        }
        if (instance.getLayer("district-names")) instance.setLayerZoomRange("district-names", districtRevealZoom(), revealZoom);
      }
      instance.on("moveend", updateStreetThreshold);
      const districtRevealZoom = () => {
        const state = instance.cameraForBounds(mapAreas.maharashtra.bounds, { padding: cameraPadding });
        return Math.max((home?.zoom ?? 0) + 0.25, (state?.zoom ?? 5) - 0.25);
      };
      instance.getCanvas().setAttribute("aria-label", "Interactive map of India");
      instance.touchZoomRotate.disableRotation();
      instance.on("sourcedataloading", (event) => {
        if (event.sourceId === "streets" && instance.getZoom() >= revealZoom) setStreetNotice("Loading street details…");
      });
      instance.on("sourcedata", (event) => {
        if (event.sourceId === "streets" && event.isSourceLoaded) {
          setStreetNotice((notice) => notice === "Loading street details…" ? "" : notice);
        }
      });
      instance.on("zoomend", () => {
        if (instance.getZoom() < revealZoom) setStreetNotice("");
      });
      instance.on("error", (event) => {
        if (event.error.message.includes("Worker failed to load")) setStatus("unavailable");
        if ("sourceId" in event && event.sourceId === "streets" && instance.getZoom() >= revealZoom) {
          setStreetNotice("Some street detail is unavailable.");
        }
      });

      const refit = () => {
        const zoom = instance.getZoom();
        const center = instance.getCenter();
        const atHome = !home || zoom <= (home.zoom ?? 0) + 0.001;
        instance.setMaxBounds(indiaMaxBounds(host!.clientWidth, host!.clientHeight));
        instance.resize();
        home = instance.cameraForBounds(mapAreas.india.bounds, { padding: cameraPadding });
        if (home?.zoom !== undefined) instance.setMinZoom(home.zoom);
        if (home && atHome) instance.jumpTo(home);
        else instance.jumpTo({ center, zoom: Math.max(zoom, instance.getMinZoom()) });
        if (instance.isStyleLoaded()) updateStreetThreshold();
        if (instance.getLayer("district-lines")) instance.setLayerZoomRange("district-lines", districtRevealZoom(), 24);
        if (instance.getLayer("district-areas")) instance.setLayerZoomRange("district-areas", districtRevealZoom(), 24);
        if (instance.getLayer("district-names")) instance.setLayerZoomRange("district-names", districtRevealZoom(), revealZoom);
      };
      refit();
      observer = new ResizeObserver(refit);
      observer.observe(frame!);

      instance.once("load", async () => {
        let layoutStates: (() => void) | undefined;
        void addMapContext(instance, Marker, controller.signal, () => layoutStates?.()).catch(error => {
          if (!controller.signal.aborted) console.warn("Could not load neighbouring geography.", error);
        });
        updateStreetThreshold();
        instance.addSource("city-preview", {
          type: "image", url: "/maps/chandrapur-street-preview.png", coordinates: cityPreviewCorners,
        });
        instance.addLayer({
          id: "city-preview", type: "raster", source: "city-preview",
          paint: { "raster-fade-duration": 0, "raster-opacity": previewOpacity(revealZoom) },
        }, "greenspace");
        try {
          const boundaries = await fetch(adminBoundariesUrl, { signal: controller.signal });
          if (!boundaries.ok || controller.signal.aborted) return;
          type Boundary = Pick<Outline, "geometry" | "type"> & { properties: { name: string; level: string } };
          const data: { type: "FeatureCollection"; features: Boundary[] } = await boundaries.json();
          if (controller.signal.aborted) return;
          let atStreetScale = false;
          function updateRegionCaption() {
            atStreetScale = instance.getZoom() >= revealZoom;
            if (!atStreetScale) {
              setRegionCaption("");
              return;
            }
            const point = instance.project(instance.getCenter());
            const matches = instance.queryRenderedFeatures(point, { layers: ["district-areas", "state-areas"] });
            const district = matches.find(f => f.layer.id === "district-areas")?.properties;
            const state = district?.state ?? matches.find(f => f.layer.id === "state-areas")?.properties.name;
            setRegionCaption([district && district.name + " district", state].filter(Boolean).join(" · "));
          }
          instance.addSource(regionsSource, { type: "geojson", data });
          instance.addSource("districts", { type: "geojson", data: "/maps/india-districts.geojson" });
          instance.addSource("district-labels", { type: "geojson", data: "/maps/india-district-labels.geojson" });
          instance.addSource("state-borders", { type: "geojson", data: "/maps/india-state-borders.geojson" });
          instance.addLayer({
            id: "state-areas", type: "fill", source: regionsSource, paint: { "fill-opacity": 0 },
          }, "greenspace");
          instance.addLayer({
            id: "district-areas", type: "fill", source: "districts", minzoom: districtRevealZoom(),
            paint: { "fill-opacity": 0 },
          }, "greenspace");
          instance.addLayer({
            id: "district-lines", type: "line", source: "districts", minzoom: districtRevealZoom(),
            paint: { "line-color": "#9ca291", "line-width": 0.6 },
          }, "country-outline");
          instance.addLayer({
            id: "state-lines", type: "line", source: "state-borders",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["interpolate", ["linear"], ["zoom"], 4, "#75856f", 6, "#69546f"],
              "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.9, 6, 1.8, 8, 2.5],
            },
          }, "country-outline");
          layoutStates = showStateNames(instance, stateLabelPoints(data.features), districtRevealZoom, onLand);
          instance.addLayer({
            id: "district-names", type: "symbol", source: "district-labels",
            minzoom: districtRevealZoom(), maxzoom: revealZoom,
            layout: { "text-field": ["get", "name"], "text-font": ["sans-serif"],
              "text-transform": "uppercase",
              "text-size": 11, "text-max-width": 10, "text-padding": 1,
              "text-variable-anchor": ["center", "top", "bottom", "left", "right"] },
            paint: { "text-color": "#4d584c", "text-halo-color": "#fffdf5", "text-halo-width": 1.5 },
          }, "clusters");
          instance.on("moveend", updateRegionCaption);
          instance.on("sourcedata", event => {
            if (event.sourceId === "districts" && event.isSourceLoaded && instance.getZoom() >= revealZoom) {
              instance.once("render", updateRegionCaption);
            }
          });
          instance.on("zoom", () => {
            if ((instance.getZoom() >= revealZoom) !== atStreetScale) updateRegionCaption();
          });
          updateRegionCaption();
          instance.on("click", (event) => {
            if (pickPin.current) return;
            if (instance.queryRenderedFeatures(event.point, { layers: ["spots", "spot-names", "clusters"] }).length) return;
            const districtScale = instance.getZoom() >= districtRevealZoom();
            const hits = instance.queryRenderedFeatures(event.point, { layers: [districtScale ? "district-areas" : "state-areas"] });
            if (!districtScale && hits.some(f => f.properties.name === "MAHARASHTRA")) goTo("maharashtra");
            if (districtScale && hits.some(f => f.properties.state === "MAHARASHTRA" && f.properties.name === "CHANDRAPUR")) {
              const districtCamera = instance.cameraForBounds(mapAreas.chandrapur.bounds, { padding: cameraPadding, maxZoom: 10 });
              if (districtCamera?.zoom !== undefined && instance.getZoom() < districtCamera.zoom - 0.01) goTo("chandrapur");
            }
          });
        } catch (error) {
          console.warn("Could not load administrative map layers.", error);
        } finally {
          if (!controller.signal.aborted) setStatus("ready");
        }
      });

      instance.on("click", (event) => {
        pickPin.current?.({ longitude: event.lngLat.lng, latitude: event.lngLat.lat });
      });
      instance.on("click", ["spots", "spot-names"], (event) => {
        if (pickPin.current) return;
        const id: unknown = event.features?.[0]?.properties.id;
        if (typeof id === "string") {
          setDetailError(false);
          setSelectedId(id);
        }
      });
      instance.on("click", "clusters", async (event) => {
        if (pickPin.current) return;
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const source = instance.getSource<GeoJSONSource>("spots");
        const clusterId: unknown = feature.properties.cluster_id;
        if (!source || typeof clusterId !== "number") return;
        try {
          const zoom = await source.getClusterExpansionZoom(clusterId);
          if (controller.signal.aborted) return;
          const [longitude, latitude] = feature.geometry.coordinates;
          instance.easeTo({ center: [longitude, latitude], zoom: Math.max(zoom, revealZoom + 0.3), duration: 420 });
        } catch {
          // The published markers can change while a cluster is being expanded.
        }
      });
      for (const layer of ["spots", "spot-names", "clusters"]) {
        instance.on("mouseenter", layer, () => { instance.getCanvas().style.cursor = "pointer"; });
        instance.on("mouseleave", layer, () => { instance.getCanvas().style.cursor = ""; });
      }
    }

    void setup().catch((error) => {
      if (!controller.signal.aborted) {
        console.warn("Could not initialize the India map.", error);
        setStatus("unavailable");
      }
    });
    return () => {
      controller.abort();
      observer?.disconnect();
      isInIndia.current = null;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/spots", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Catalog unavailable");
        setSpots(spotListSchema.parse(await response.json()).spots);
      })
      .catch(() => { if (!controller.signal.aborted) setCatalogError(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (status !== "ready") return;
    map.current?.getSource<GeoJSONSource>("spots")?.setData(placeData(spots ?? []));
  }, [spots, status]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || status !== "ready") return;
    const origin = nearby.origin;
    const coordinates = origin && [origin.coordinates.longitude, origin.coordinates.latitude] as [number, number];
    instance.getSource<GeoJSONSource>(originSource)?.setData({
      type: "FeatureCollection",
      features: coordinates ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates } }] : [],
    });
    if (origin?.method === "device" && coordinates && isInIndia.current?.(...coordinates)) {
      instance.easeTo({ center: coordinates, zoom: Math.max(instance.getZoom(), 8), duration: 420 });
    }
  }, [nearby.origin, status]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    void fetch(`/api/v1/spots/${encodeURIComponent(selectedId)}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Spot detail unavailable");
        const spot = spotDetailSchema.parse(await response.json());
        if (!controller.signal.aborted) setDetail(spot);
      })
      .catch(() => { if (!controller.signal.aborted) setDetailError(true); });
    return () => controller.abort();
  }, [selectedId]);

  function goTo(target: MapArea) {
    setSelectedId(null);
    const instance = map.current;
    instance?.fitBounds(mapAreas[target].bounds, { padding: cameraPadding, duration: 600, maxZoom: 10 });
  }

  const visibleDetail = detail?.id === selectedId ? detail : null;
  const visiblePlaces = nearby.origin ? nearby.lookup?.status === "ready" ? nearby.lookup.spots : null : spots;

  return (
    <div className="guide-layout">
      <section className={nearby.placingPin ? "map-panel placing-pin" : "map-panel"} aria-label="Map"
        onKeyDown={(event) => { if (event.key === "Escape" && nearby.placingPin) nearby.cancelPin(); }}>
        <div className="map-stage" ref={slot}>
          <div className="map-canvas" ref={container} />
          {status !== "ready" && (
            <p className="map-message" role="status">
              {status === "loading" ? "Loading map…" : "Map outline unavailable. The place list is still available."}
            </p>
          )}
        </div>
        {streetNotice && <div className="street-status" role="status">{streetNotice}</div>}
        {status === "ready" && (
          <div className="map-zoom" aria-label="Map zoom">
            <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>+</button>
            <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>−</button>
          </div>
        )}
        {status === "ready" && (
          <div className="map-credit">
            {regionCaption && <p className="map-region" aria-label="Map region">{regionCaption}</p>}
            <a href="https://surveyofindia.gov.in/pages/outline-maps-of-india">Survey of India</a>
            {" · "}
            <a href="https://openfreemap.org/">OpenFreeMap</a>
            {" · "}
            <a href="https://openmaptiles.org/">OpenMapTiles</a>
            {" · "}
            <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
          </div>
        )}
      </section>

      <section className="places-panel" aria-labelledby="places-heading">
        <h2 id="places-heading">Places in Chandrapur</h2>
        <NearbyControls nearby={nearby} mapReady={status === "ready"} useCenter={() => {
          const center = map.current?.getCenter();
          if (center) nearby.placePin({ longitude: center.lng, latitude: center.lat });
        }} />
        {!nearby.origin && catalogError && <p role="status">The place list is temporarily unavailable.</p>}
        {!nearby.origin && !catalogError && !spots && <p role="status">Loading places…</p>}
        {nearby.origin && nearby.lookup?.status === "loading" && <p role="status">Finding nearby places…</p>}
        {nearby.origin && nearby.lookup?.status === "error" && <p role="status">Nearby places are temporarily unavailable.</p>}
        {visiblePlaces?.length === 0 && <p>No verified places have been published yet.</p>}
        {visiblePlaces && visiblePlaces.length > 0 && (
          <ul className="spot-list">
            {visiblePlaces.map((spot) => (
              <li key={spot.id}>
                <button type="button" onClick={() => {
                  setDetailError(false);
                  setSelectedId(spot.id);
                  if (map.current && status === "ready") {

                    const threshold = streetRevealZoom(map.current.getContainer().clientHeight,
                      spot.coordinates.latitude, map.current.getVerticalFieldOfView());
                    map.current.easeTo({ center: [spot.coordinates.longitude, spot.coordinates.latitude],
                      zoom: Math.max(14, threshold + 0.06), duration: 420 });
                  }
                }}>
                  {spot.name}
                  {"distanceMetres" in spot && typeof spot.distanceMetres === "number" && (
                    <span className="spot-distance">{formatDistance(spot.distanceMetres)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selectedId && (
        <SpotSheet key={selectedId} spot={visibleDetail} error={detailError} close={() => {
          setSelectedId(null);
          setDetailError(false);
        }} />
      )}
    </div>
  );
}
