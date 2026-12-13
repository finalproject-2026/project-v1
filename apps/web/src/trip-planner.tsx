"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  optionsSchema, planInputSchema, planSchema, type Estimate, type Plan, type PlanOptions,
} from "@guide/shared/planner";
import { Source } from "./map/spot-sheet";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
function rupees(paise: number | null) {
  return paise === null ? "Not available yet" : currency.format(paise / 100);
}

function Charge({ label, estimate }: { label: string; estimate: Estimate }) {
  return <p>{label} · {rupees(estimate.knownPaise)}
    {estimate.missing.length > 0 && estimate.knownPaise !== null &&
      <small> · Missing {estimate.missing.join(", ")}</small>}
  </p>;
}

function Results({ plan }: { plan: Plan }) {
  const scheduled = plan.days.some(day => day.stops.length > 0);
  return (
    <section className="trip-results" aria-live="polite">
      {scheduled ? <>
        <h3>Known group charges · {rupees(plan.knownPaise)}</h3>
        {!plan.completeCosts && <p>Some prices are missing. The budget fit is unconfirmed.</p>}
        <p>Entry and car travel only. All times are in IST.</p>
        {plan.days.map((day, i) => (
          <section key={day.date}>
            <h3>Day {i + 1} · {day.date}</h3>
            {!day.stops.length && <p>No visits scheduled.</p>}
            {day.stops.map(stop => {
              const sources = [stop.source, ...stop.timingSources, ...stop.entry.sources];
              if (stop.drive) sources.push(stop.drive.source, ...stop.drive.cost.sources);
              const distinct = new Map(sources.map(source => [JSON.stringify(source), source]));
              return <article key={stop.id}>
                <strong>{stop.visitStart}–{stop.departure} · {stop.name}</strong>
                {stop.drive && <Charge label={`${stop.drive.minutes} min by car · Arrive ${stop.arrival}`} estimate={stop.drive.cost} />}
                <Charge label="Entry" estimate={stop.entry} />
                <details><summary>Sources and dates</summary>
                  {Array.from(distinct, ([key, source]) => <Source key={key} source={source} />)}
                </details>
              </article>;
            })}
            {day.returnDrive && <article>
              <Charge label={`Return by ${day.returnDrive.arrival} · ${day.returnDrive.minutes} min`} estimate={day.returnDrive.cost} />
              <Source source={day.returnDrive.source} />
              {day.returnDrive.cost.sources.map((source, i) => <Source key={i} source={source} />)}
            </article>}
          </section>
        ))}
      </> : <p>No visits could be scheduled for this trip.</p>}
      {plan.unscheduled.length > 0 && <h3>Unscheduled places</h3>}
      {plan.unscheduled.map(spot => <article key={spot.id}>
        <strong>{spot.name}</strong>
        <p>{spot.reason}</p>
        <Source source={spot.source} />
      </article>)}
    </section>
  );
}

export function TripPlanner() {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [options, setOptions] = useState<PlanOptions | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(true);

  async function open() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setOptions(null);
    setPending(false);
    setError("");
    setPlan(null);
    setEditing(true);
    dialog.current?.showModal();
    try {
      const response = await fetch("/api/v1/plan/options", { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error();
      const choices = optionsSchema.parse(await response.json());
      if (!controller.signal.aborted) setOptions(choices);
    } catch {
      if (!controller.signal.aborted) setError("Trip options are temporarily unavailable.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!options || pending) return;
    const fields = new FormData(event.currentTarget);
    const visitors = options.classes.map(visitorClass => ({
      visitorClass, count: Number(fields.get("class-" + visitorClass)),
    })).filter(group => group.count > 0);
    if (!visitors.length) return setError("Add at least one visitor.");
    const input = planInputSchema.safeParse({
      startDate: fields.get("date"), days: Number(fields.get("days")), originId: fields.get("origin"),
      start: fields.get("start"), end: fields.get("end"), returnToOrigin: fields.has("return"),
      visitors, vehicles: Number(fields.get("cars")), pace: fields.get("pace"), interests: fields.getAll("interest"),
      budgetPaise: fields.get("budget") ? Math.round(Number(fields.get("budget")) * 100) : null,
    });
    if (!input.success) return setError(input.error.issues[0].message);
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/plan", { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.data) });
      if (!response.ok) throw new Error();
      const result = planSchema.parse(await response.json());
      if (controller.signal.aborted) return;
      setPlan(result);
      setEditing(false);
      dialog.current?.scrollTo(0, 0);
    } catch {
      if (!controller.signal.aborted) setError("Could not check this trip. Reopen the planner to refresh your options.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return <>
    <button className="trip-action" type="button" onClick={open}>Plan a trip</button>
    <dialog className="trip-dialog" ref={dialog} aria-labelledby="trip-heading" onClose={() => request.current?.abort()}>
      <div className="sheet-heading">
        <h2 id="trip-heading">{editing ? "Plan a trip" : "Your Chandrapur trip"}</h2>
        <button aria-label="Close planner" onClick={() => dialog.current?.close()}>×</button>
      </div>
      {!options && !error && <p role="status">Loading trip options…</p>}
      {options && <form hidden={!editing} onSubmit={submit}>
        <fieldset disabled={pending}>
          <label>Starting point
            <select name="origin" disabled={!options.origins.length} required>
              {!options.origins.length && <option>Not available yet</option>}
              {options.origins.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          {!options.origins.length && <p>Verified starting points and routes are pending. Check which places still need details.</p>}
          <div className="trip-grid">
            <label>Start date<input name="date" type="date" required
              defaultValue={new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date())} /></label>
            <label>Trip length<select name="days">{[1, 2, 3].map(n =>
              <option key={n} value={n}>{n} {n === 1 ? "day" : "days"}</option>)}</select></label>
            <label>Daily start (IST)<input name="start" type="time" required defaultValue="09:00" /></label>
            <label>Daily end (IST)<input name="end" type="time" required defaultValue="18:00" /></label>
            {options.classes.map(c => <label key={c} className="trip-class">{c.replaceAll("-", " ")}
              <input type="number" min="0" max="1000" name={"class-" + c} defaultValue={c === "adult" ? 1 : 0} required />
            </label>)}
            <label>Cars<input name="cars" type="number" min="1" max="1000" defaultValue={1} required /></label>
            <label>Visit pace<select name="pace" defaultValue="steady">
              <option value="relaxed">Relaxed</option><option value="steady">Steady</option><option value="quick">Quick</option>
            </select></label>
          </div>
          <label>Group budget (₹)<input name="budget" type="number" min="0" step="0.01" placeholder="Optional" /></label>
          <label className="trip-check"><input name="return" type="checkbox" />Return to the start each day</label>
          {options.categories.length > 0 && <fieldset className="trip-interests">
            <legend>Interests</legend>
            {options.categories.map(c => <label className="trip-check" key={c}>
              <input type="checkbox" name="interest" value={c} />{c}
            </label>)}
          </fieldset>}
          <button className="trip-action">{pending ? "Checking…" : options.origins.length ? "Build itinerary" : "Check availability"}</button>
        </fieldset>
      </form>}
      {error && <p role="alert">{error}</p>}
      {!editing && plan && <>
        <Results plan={plan} />
        <button className="trip-action" onClick={() => setEditing(true)}>Edit trip</button>
      </>}
    </dialog>
  </>;
}
