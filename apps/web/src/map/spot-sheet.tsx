"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SpotDetail } from "@guide/shared/catalog";
import { placeValues } from "@guide/shared/workbook";
import { spotPreview } from "../../tests/fixtures/spot-preview";
import { formatDistance } from "./nearby";

const preview = process.env.NODE_ENV === "development" ? spotPreview : null;
const unknown = "Not available yet";
const ratingCount = new Intl.NumberFormat("en-IN");

export function Source({ source }: { source: SpotDetail["facts"][number]["source"] }) {
  return (
    <small className="source">
      {source.url ? <a href={source.url}>{source.label}</a> : source.label}
      {" · Verified "}
      <time dateTime={source.verifiedAt}>{source.verifiedAt}</time>
    </small>
  );
}

function Price({ value }: { value: unknown }) {
  const fee = placeValues.fee.safeParse(value);
  if (!fee.success) return <p>{unknown}</p>;
  const { amount_paise, visitor_class, per } = fee.data;
  const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0 })
    .format(amount_paise / 100);
  return <div className="detail-pair">
    <span>{visitor_class === "all" ? "All visitors" : visitor_class.replaceAll("-", " ")}</span>
    <strong>{amount} per {per}</strong>
  </div>;
}

const weekdays = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday",
  fri: "Friday", sat: "Saturday", sun: "Sunday" };

function localTime(time: string) {
  const [hour, minute] = time.split(":");
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "am" : "pm"}`;
}

function timingRows(fact: SpotDetail["facts"][number]) {
  switch (fact.key) {
    case "opening_hours": {
      const hours = placeValues.opening_hours.safeParse(fact.value);
      if (!hours.success) return [];
      return Object.entries(weekdays).flatMap(([key, label]) => {
        const intervals = hours.data.filter(h => h.weekday === key).sort((a, b) => a.opens.localeCompare(b.opens));
        if (!intervals.length) return [];
        return [{ label, value: intervals.map(h => localTime(h.opens) + " – " + localTime(h.closes)).join(", ") }];
      });
    }
    case "last_entry": {
      const last = placeValues.last_entry.safeParse(fact.value);
      return last.success ? [{ label: "Last entry", value: localTime(last.data) }] : [];
    }
    case "weekly_closed_days": {
      const days = placeValues.weekly_closed_days.safeParse(fact.value);
      return days.success ? [{ label: "Weekly closure", value: days.data.map(d => weekdays[d]).join(", ") || "None" }] : [];
    }
    case "closed_dates": {
      const range = placeValues.closed_dates.safeParse(fact.value);
      if (!range.success) return [];
      const { from, to } = range.data;
      return [{ label: "Closed", value: from === to ? from : from + " to " + to }];
    }
    default: return [];
  }
}

function Photos({ photos }: Pick<SpotDetail, "photos">) {
  if (!photos.length) return <div className="photo-placeholder">
    <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="2" y="4" width="20" height="16" rx="3" />
      <circle cx="8" cy="9" r="2" />
      <path d="M3 18l5-5 3 3 5-6 6 7" />
    </svg>
    {unknown}
  </div>;
  return <div className="place-gallery">{photos.map(photo => (
    <figure key={photo.assetPath}>
      <a href={photo.assetPath}><img src={photo.assetPath} loading="lazy" alt={photo.caption} /></a>
      <figcaption>{photo.caption} · {photo.credit}</figcaption>
      <Source source={photo.source} />
    </figure>
  ))}</div>;
}

const stationTypes = [
  ["airport", "Airport"], ["railway_station", "Railway station"], ["bus_stand", "Bus stand"],
] as const;

function NearbyStations({ stations }: Pick<SpotDetail, "stations">) {
  return <div className="station-list">{stationTypes.map(([kind, label]) => {
    const matches = stations.filter(station => station.kind === kind);
    const sample = !matches.length && preview?.stations[kind];
    return <div key={kind}>
      <h4>{label} {sample && <span className="sample-tag">Sample</span>}</h4>
      {matches.map(({ name, distance, source }, i) => {
        const sources = [source, name?.source, distance?.source].filter(s => s !== undefined);
        const distinct = new Map(sources.map(s => [JSON.stringify(s), s]));
        return <div key={i}>
          <div className="detail-pair">
            <span>{name?.value ?? unknown}</span>
            <strong>{distance ? formatDistance(distance.metres) : unknown}</strong>
          </div>
          {Array.from(distinct, ([key, s]) => <Source key={key} source={s} />)}
        </div>;
      })}
      {sample && <div className="detail-pair"><span>{sample.name}</span><strong>{formatDistance(sample.metres)}</strong></div>}
      {!matches.length && !sample && <p>{unknown}</p>}
    </div>;
  })}</div>;
}

function StoryAudio({ spot }: { spot: SpotDetail }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "elevenlabs" | "device" | "error" | "unavailable">("idle");
  const active = state === "loading" || state === "elevenlabs" || state === "device";

  function stop() {
    const player = audio.current;
    if (player) {
      audio.current = null;
      player.pause();
      player.removeAttribute("src");
      player.load();
    }
    if (utterance.current) {
      utterance.current = null;
      window.speechSynthesis.cancel();
    }
  }

  useEffect(() => stop, []);

  function toggle() {
    if (active) {
      stop();
      setState("idle");
      return;
    }
    // The API can be reconfigured while a place sheet is still open.
    const player = new Audio();
    audio.current = player;
    setState("loading");
    player.onplaying = () => {
      if (audio.current === player) setState("elevenlabs");
    };
    player.onended = () => {
      if (audio.current !== player) return;
      audio.current = null;
      setState("idle");
    };
    function playbackFailed() {
      if (audio.current !== player) return;
      stop();
      setState("error");
    }
    player.onerror = playbackFailed;
    player.src = `/api/v1/spots/${spot.id}/narration`;
    void player.play().catch(playbackFailed);
  }

  function readOnDevice() {
    const speech = window.speechSynthesis;
    if (!speech || typeof window.SpeechSynthesisUtterance !== "function") {
      setState("unavailable");
      return;
    }

    const voices = speech.getVoices();
    const english = voices.filter(({ lang }) => /^en(?:-|$)/i.test(lang));
    const voice = english.find(({ lang, localService }) => lang.toLowerCase() === "en-in" && localService) ??
      english.find(({ localService }) => localService) ?? english[0];
    if (voices.length && !voice) {
      setState("unavailable");
      return;
    }

    const reading = new SpeechSynthesisUtterance(spot.story.map(block => block.text).join("\n\n"));
    reading.lang = voice?.lang ?? "en-IN";
    if (voice) reading.voice = voice;
    reading.onend = () => {
      if (utterance.current !== reading) return;
      utterance.current = null;
      setState("idle");
    };
    reading.onerror = () => {
      if (utterance.current !== reading) return;
      utterance.current = null;
      setState("unavailable");
    };

    utterance.current = reading;
    setState("device");
    speech.speak(reading);
  }

  return (
    <div className="story-audio">
      <button type="button" onClick={toggle}>{active ? "Stop" : "Listen"}</button>
      {state === "loading" && <p role="status">Loading ElevenLabs…</p>}
      {state === "elevenlabs" && <p role="status">Playing via ElevenLabs</p>}
      {state === "device" && <p role="status">Using device voice</p>}
      {state === "error" && (
        <>
          <p role="status">ElevenLabs couldn’t play. Tap Listen to retry.</p>
          <button type="button" onClick={readOnDevice}>Use device voice</button>
        </>
      )}
      {state === "unavailable" && <p role="status">Audio unavailable. Tap Listen to retry.</p>}
    </div>
  );
}

export function SpotSheet({ spot, error, close }: { spot: SpotDetail | null; error: boolean; close: () => void }) {
  const heading = useId();
  const storyId = useId();
  const sheet = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const first = spot?.story[0];
  const canExpand = spot && first && (spot.story.length > 1 || first.text.length > 110);
  const excerpt = first?.text.match(/^.{1,109}?[.!?](?=\s|$)/u)?.[0] ??
    (first && first.text.length > 110 ? first.text.slice(0, 107).replace(/\s+\S*$/, "") + "…" : first?.text);
  const fees = spot?.facts.filter((fact) => fact.key === "fee") ?? [];
  const timings = spot?.facts.flatMap(fact => {
    const rows = timingRows(fact);
    return rows.length ? [{ fact, rows }] : [];
  }) ?? [];
  const season = spot?.facts.find((fact) => fact.key === "best_season");
  const pin = spot?.facts.find((fact) => fact.key === `${spot.coordinateKind}_coordinates`);
  const category = spot?.facts.find((fact) => fact.key === "category" && fact.scope === "default");
  const categoryValue = typeof category?.value === "string" ? category.value : null;
  const sampleCategory = categoryValue === null ? preview?.category : undefined;
  return (
    <section ref={sheet} className="spot-sheet" aria-labelledby={heading} onKeyDown={(event) => {
      if (event.key === "Escape") close();
    }}>
      <div className="sheet-heading">
        <h2 id={heading}>{spot?.name ?? "Place details"}</h2>
        <button type="button" autoFocus onClick={close} aria-label="Close place details">×</button>
      </div>
      {error && <p role="status">Place details are temporarily unavailable.</p>}
      {!spot && !error && <p role="status">Loading place…</p>}
      {spot && (
        <>
          <dl className="spot-summary">
            <div>
              <dt>Category {sampleCategory && <span className="sample-tag">Sample</span>}</dt>
              <dd>
                <strong className="spot-category">{categoryValue ?? sampleCategory ?? unknown}</strong>
                {category && categoryValue !== null && <Source source={category.source} />}
              </dd>
            </div>
            <div>
              <dt>Rating {preview && <span className="sample-tag">Sample</span>}</dt>
              <dd>
                {preview ? (
                  <>
                    <strong>{preview.rating.score.toFixed(1)} out of 5</strong>
                    <span className="rating-count">{ratingCount.format(preview.rating.count)} ratings</span>
                  </>
                ) : unknown}
              </dd>
            </div>
          </dl>
          <section className="place-section">
            <div className="story-heading">
              <h3>General information</h3>
              {spot.story.length > 0 && <StoryAudio spot={spot} />}
            </div>
            <div id={storyId}>
              {canExpand && !expanded ? (
                <div className="story-block story-preview">
                  <p>{excerpt}</p>
                  <Source source={first.source} />
                </div>
              ) : spot.story.map((block, index) => (
                <div key={index} className="story-block">
                  <p>{block.text}</p>
                  <Source source={block.source} />
                </div>
              ))}
            </div>
            {canExpand && <button type="button" className="story-toggle" aria-expanded={expanded} aria-controls={storyId}
              onClick={() => {
                if (expanded) sheet.current?.scrollTo({ top: 0 });
                setExpanded(!expanded);
              }}>
              {expanded ? "View less" : "View more"}
            </button>}
            <details className="spot-more" hidden={!!canExpand && !expanded}>
              <summary>Map pin and best season</summary>
              <dl className="spot-facts">
                <dt>Map pin</dt>
                <dd>
                  {spot.coordinateKind === "site" ? "Site location" : "Visitor entrance"}
                  {pin && <Source source={pin.source} />}
                </dd>
                {spot.coordinateKind === "site" && (
                  <>
                    <dt>Entrance directions</dt>
                    <dd>Not available yet</dd>
                  </>
                )}
                <dt>Best season</dt>
                <dd>
                  {typeof season?.value === "string" ? season.value : "Not available yet"}
                  {season && <Source source={season.source} />}
                </dd>
              </dl>
            </details>
          </section>
          <section className={spot.photos.length ? "place-section" : "place-section empty-photos"}>
            <h3>Photos</h3>
            <Photos photos={spot.photos} />
          </section>
          <section className="place-section">
            <h3>Entry fee {preview && !fees.length && <span className="sample-tag">Sample</span>}</h3>
            {fees.map(fee => <div key={fee.scope}>
              <Price value={fee.value} />
              <Source source={fee.source} />
            </div>)}
            {!fees.length && (preview ? preview.fees.map(fee => <Price key={fee.visitor_class} value={fee} />) : <p>{unknown}</p>)}
          </section>
          <section className="place-section">
            <h3>Timings {preview && !timings.length && <span className="sample-tag">Sample</span>}</h3>
            {timings.map(({ fact, rows }) => <div key={fact.key + "/" + fact.scope}>
              {rows.map(row => <div key={row.label} className="detail-pair"><span>{row.label}</span><strong>{row.value}</strong></div>)}
              <Source source={fact.source} />
            </div>)}
            {!timings.length && (preview ? preview.timings.map(row =>
              <div key={row.label} className="detail-pair"><span>{row.label}</span><strong>{row.value}</strong></div>) : <p>{unknown}</p>)}
          </section>
          <section className="place-section">
            <h3>Nearby stations</h3>
            <p>Road distance from this place</p>
            <NearbyStations stations={spot.stations} />
          </section>
        </>
      )}
    </section>
  );
}
