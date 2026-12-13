"use client";

import { useEffect, useRef, useState } from "react";
import { nearbyListSchema, type Coordinates, type NearbySpot } from "@guide/shared/catalog";

type Origin = { coordinates: Coordinates; method: "device" | "pin" };
type Lookup = { status: "loading" | "error" } | { status: "ready"; spots: NearbySpot[] };

export function useNearby(isInIndia: (coordinates: Coordinates) => boolean | undefined) {
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [placingPin, setPlacingPin] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef(0);

  useEffect(() => () => { request.current += 1; }, []);

  useEffect(() => {
    if (!origin) return;
    const { latitude, longitude } = origin.coordinates;
    const query = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
    const controller = new AbortController();
    void fetch(`/api/v1/nearby?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Nearby results unavailable");
        const { spots } = nearbyListSchema.parse(await response.json());
        if (!controller.signal.aborted) setLookup({ status: "ready", spots });
      })
      .catch(() => { if (!controller.signal.aborted) setLookup({ status: "error" }); });
    return () => controller.abort();
  }, [origin]);

  function setNearbyOrigin(coordinates: Coordinates, method: Origin["method"]) {
    if (isInIndia(coordinates) === false) {
      setMessage(method === "device"
        ? "Your location is outside the India map. Choose a point on the map."
        : "Choose a point inside the India outline.");
      return;
    }
    setMessage("");
    setPlacingPin(false);
    setLookup({ status: "loading" });
    setOrigin({ coordinates, method });
  }

  function locate() {
    request.current += 1;
    const attempt = request.current;
    setPlacingPin(false);
    setMessage("");
    if (!navigator.geolocation) {
      setMessage("This browser cannot share your location. You can drop a pin on the map.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (attempt !== request.current) return;
        setLocating(false);
        setNearbyOrigin({ longitude: coords.longitude, latitude: coords.latitude }, "device");
      },
      () => {
        if (attempt !== request.current) return;
        setLocating(false);
        setMessage("Your location is unavailable. You can drop a pin on the map.");
      },
      { timeout: 8_000, maximumAge: 30_000 },
    );
  }

  function beginPin() {
    request.current += 1;
    setLocating(false);
    setMessage("");
    setPlacingPin(true);
  }

  function cancelPin() {
    setPlacingPin(false);
    setMessage("");
  }

  function clear() {
    request.current += 1;
    setLocating(false);
    cancelPin();
    setOrigin(null);
    setLookup(null);
  }

  return {
    origin, lookup, placingPin, locating, message,
    locate, beginPin, cancelPin, clear,
    placePin: (coordinates: Coordinates) => setNearbyOrigin(coordinates, "pin"),
  };
}

export function NearbyControls({
  nearby,
  mapReady,
  useCenter,
}: {
  nearby: ReturnType<typeof useNearby>;
  mapReady: boolean;
  useCenter: () => void;
}) {
  return (
    <div className="nearby-controls">
      <h3>Near me</h3>
      <div className="nearby-actions">
        <button type="button" onClick={nearby.locate} disabled={nearby.locating}>Use my location</button>
        <button type="button" aria-pressed={nearby.placingPin} onClick={nearby.beginPin} disabled={!mapReady}>Drop a pin</button>
        {nearby.origin && <button type="button" onClick={nearby.clear}>Clear location</button>}
      </div>
      {nearby.placingPin && (
        <>
          <p role="status">Tap the map to place your pin.</p>
          <div className="nearby-actions">
            <button type="button" onClick={useCenter}>Use map center</button>
            <button type="button" onClick={nearby.cancelPin}>Cancel pin</button>
          </div>
        </>
      )}
      {nearby.locating && <p role="status">Finding your location…</p>}
      {nearby.message && <p role="status">{nearby.message}</p>}
      {nearby.origin && !nearby.placingPin && (
        <p className="nearby-origin">{nearby.origin.method === "pin" ? "Distances from your pin" : "Distances from your location"} · Straight-line</p>
      )}
    </div>
  );
}

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function formatDistance(metres: number) {
  if (metres < 1_000) return `${number.format(Math.round(metres))} m`;
  return `${number.format(metres / 1_000)} km`;
}
