import { planSchema, type Estimate, type Plan, type PlanInput } from "@guide/shared/planner";
import type { Destination, PlanningCatalog } from "./catalog";

type Day = Plan["days"][number];
type Candidate = Pick<Destination, "id" | "category" | "name">;
export type Selector = (candidates: Candidate[], interests: string[], signal: AbortSignal) => Promise<unknown>;

async function rank(spots: Destination[], interests: string[], select?: Selector) {
  const byId = new Map(spots.map(spot => [spot.id, spot]));
  if (select && spots.length) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      const candidates = spots.map(({ id, name, category }) => ({ id, name, category }));
      const ids = await Promise.race([
        select(candidates, [...interests], controller.signal),
        new Promise<null>(resolve => controller.signal.addEventListener("abort", () => resolve(null))),
      ]);
      if (Array.isArray(ids) && ids.length && ids.length <= spots.length &&
          new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && byId.has(id))) {
        return ids.map(id => byId.get(id)!);
      }
    } catch {
      // The same scheduler handles a local order if selection fails.
    } finally {
      clearTimeout(timeout);
    }
  }
  const match = (spot: Destination) => Number(spot.category !== null && interests.includes(spot.category));
  return [...spots].sort((a, b) => match(b) - match(a) || a.id.localeCompare(b.id, "en"));
}

function cost(fees: Destination["fees"], input: PlanInput): Estimate {
  const result: Estimate = { knownPaise: null, missing: [], sources: [] };
  const groups = input.visitors;
  function add(rates: Destination["fees"], count: number, label: string) {
    if (rates.length !== 1) {
      result.missing.push(label);
      return;
    }
    const rate = rates[0];
    result.knownPaise = (result.knownPaise ?? 0) + rate.value.amount_paise * count;
    result.sources.push(rate.source);
  }
  const people = fees.filter(f => f.value.per === "person");
  if (people.length) {
    for (const { visitorClass, count } of groups) {
      const specific = people.filter(f => f.value.visitor_class === visitorClass);
      add(specific.length ? specific : people.filter(f => f.value.visitor_class === "all"), count, visitorClass);
    }
  }
  for (const unit of ["group", "vehicle"] as const) {
    const rates = fees.filter(f => f.value.per === unit);
    if (!rates.length) continue;
    const common = rates.filter(f => f.value.visitor_class === "all");
    const applicable = rates.filter(f => groups.some(g => g.visitorClass === f.value.visitor_class));
    add(common.length ? common : applicable, unit === "vehicle" ? input.vehicles : 1, unit);
    if (!common.length && applicable.length === 1 && groups.length > 1) result.missing.push("mixed group");
  }
  if (!fees.length) result.missing.push("price");
  return result;
}

function minutes(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function clock(value: number) {
  return [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, "0")).join(":");
}

// All times are local wall-clock minutes in Asia/Kolkata. Use UTC only for
// calendar arithmetic on date-only strings so the server time zone is irrelevant.
const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
function visitWindow(spot: Destination, date: string, arrival: number, input: PlanInput) {
  const weekday = weekdays[new Date(date).getUTCDay()];
  const covers = (range: { from: string; to: string }) => date >= range.from && date <= range.to;
  if (spot.closedDays.some(f => f.value.includes(weekday)) || spot.closures.some(f => covers(f.value))) {
    return "Closed on this date.";
  }
  const hours = spot.hours.flatMap(f => f.value.filter(h => h.weekday === weekday).map(h => ({ ...h, source: f.source })));
  if (!hours.length) return "Opening hours for this day are unavailable.";
  const duration = spot.duration[0];
  const { min, max } = duration.value;
  const length = { relaxed: max, steady: Math.ceil((min + max) / 2), quick: min }[input.pace];
  const windows = spot.windows.filter(f => covers(f.value.dates));
  const last = Math.min(minutes(input.end), ...spot.lastEntry.map(f => minutes(f.value)));
  const available = hours.flatMap(hour => (windows.length ? windows : [null]).map(window => ({
    start: Math.max(arrival, minutes(hour.opens), window ? minutes(window.value.starts) : 0),
    end: Math.min(minutes(input.end), minutes(hour.closes), window ? minutes(window.value.ends) : Infinity),
    sources: [hour.source, duration.source, ...spot.lastEntry.map(f => f.source), ...(window ? [window.source] : [])],
  }))).sort((a, b) => a.start - b.start);
  const slot = available.find(s => s.start <= last && s.start + length <= s.end);
  if (!slot) return "The visit does not fit the available hours or last entry.";
  return { start: slot.start, end: slot.start + length, sources: slot.sources };
}

function missing(spot: Destination) {
  const gaps = [];
  if (!spot.entrance) gaps.push("visitor entrance");
  if (!spot.hours.length) gaps.push("opening hours");
  if (spot.duration.length !== 1) gaps.push("visit duration");
  return gaps.length ? "Needs verified " + gaps.join(", ") + "." : null;
}

export async function schedule(catalog: PlanningCatalog, input: PlanInput, select?: Selector): Promise<Plan> {
  const remaining = new Map(catalog.spots.map(spot => [spot.id, missing(spot)]));
  const days: Day[] = [];
  for (let i = 0; i < input.days; i++) {
    const date = new Date(input.startDate);
    date.setUTCDate(date.getUTCDate() + i);
    days.push({ date: date.toISOString().slice(0, 10), stops: [], returnDrive: null });
  }
  const origin = input.originId;
  function drive(from: string, to: string) {
    const route = catalog.routes.find(r => r.from === from && r.to === to);
    if (!route || route.times.length !== 1) return null;
    const { value, source } = route.times[0];
    return { minutes: value, source, cost: cost(route.fees, input) };
  }
  const eligible = catalog.spots.filter(spot => {
    if (remaining.get(spot.id)) return false;
    if (!origin) {
      remaining.set(spot.id, "A verified starting point is required.");
      return false;
    }
    if (input.returnToOrigin && spot.id !== origin && !drive(spot.id, origin)) {
      remaining.set(spot.id, "Return driving time is unavailable.");
      return false;
    }
    for (const day of days) {
      const window = visitWindow(spot, day.date, minutes(input.start), input);
      if (typeof window !== "string") {
        remaining.set(spot.id, null);
        return true;
      }
      remaining.set(spot.id, window);
    }
    return false;
  });
  const ordered = await rank(eligible, input.interests, select);
  let spent = 0;
  const charges: Estimate[] = [];
  for (const day of days) {
    if (!origin) break;
    let from = origin;
    let time = minutes(input.start);
    for (const spot of ordered) {
      if (!remaining.has(spot.id)) continue;
      const leg = from === spot.id ? null : drive(from, spot.id);
      if (!leg && from !== spot.id) {
        remaining.set(spot.id, "Driving time from the previous stop or starting point is unavailable.");
        continue;
      }
      const arrival = time + (leg?.minutes ?? 0);
      const slot = visitWindow(spot, day.date, arrival, input);
      if (typeof slot === "string") {
        remaining.set(spot.id, slot);
        continue;
      }
      const back = input.returnToOrigin && spot.id !== origin ? drive(spot.id, origin) : null;
      if (slot.end + (back?.minutes ?? 0) > minutes(input.end)) {
        remaining.set(spot.id, "The return drive would finish too late.");
        continue;
      }
      const entry = cost(spot.fees, input);
      const subtotal = spent + (leg?.cost.knownPaise ?? 0) + (entry.knownPaise ?? 0);
      if (input.budgetPaise !== null && subtotal + (back?.cost.knownPaise ?? 0) > input.budgetPaise) {
        remaining.set(spot.id, "Known charges would exceed your trip budget.");
        continue;
      }
      day.stops.push({ id: spot.id, name: spot.name, source: spot.source, drive: leg, arrival: clock(arrival),
        visitStart: clock(slot.start), departure: clock(slot.end), timingSources: slot.sources, entry });
      // Only the final stop's return leg is charged, after the day's order is fixed.
      day.returnDrive = back && { ...back, arrival: clock(slot.end + back.minutes) };
      charges.push(entry);
      if (leg) charges.push(leg.cost);
      spent = subtotal;
      time = slot.end;
      from = spot.id;
      remaining.delete(spot.id);
    }
    if (day.returnDrive) {
      charges.push(day.returnDrive.cost);
      spent += day.returnDrive.cost.knownPaise ?? 0;
    }
  }
  const unscheduled = catalog.spots.filter(spot => remaining.has(spot.id)).map(({ id, name, source }) => ({
    id, name, source, reason: remaining.get(id) ?? "Outside the selected itinerary.",
  }));
  return planSchema.parse({ days, unscheduled, calculatedAt: new Date().toISOString(),
    knownPaise: charges.some(c => c.knownPaise !== null) ? spent : null,
    completeCosts: charges.length > 0 && charges.every(c => !c.missing.length) });
}
