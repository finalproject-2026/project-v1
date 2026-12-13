import { expect, it, vi } from "vitest";
import type { PlanInput } from "@guide/shared/planner";
import { buildApp } from "../src/app";
import { planningCatalog } from "../src/planner/catalog";
import { schedule } from "../src/planner/schedule";

const input: PlanInput = {
  originId: "station", startDate: "2026-12-12", days: 1, start: "09:00", end: "17:00",
  visitors: [{ visitorClass: "adult", count: 2 }, { visitorClass: "child", count: 1 }],
  vehicles: 2, budgetPaise: 50000, pace: "steady", interests: ["art"], returnToOrigin: true,
};
const source = { label: "Test fixture", url: null, verifiedAt: "2026-01-01" };
const claim = (key: string, value: unknown) => ({ key, scope: "default", value, source });
const fee = (amount_paise: number, visitor_class: string, per: "person" | "group" | "vehicle") =>
  ({ amount_paise, visitor_class, per });

function example() {
  const places = ["station", "a", "b"].map(id => ({
    id, kind: id === "station" ? "railway_station" : "spot",
    facts: [
      claim("name", id), claim("entrance_coordinates", { longitude: 79, latitude: 19 }),
      claim("category", id === "b" ? "art" : "park"),
      claim("opening_hours", ["sat", "sun"].map(weekday => ({ weekday, opens: "09:30", closes: "17:00" }))),
      claim("visit_duration_minutes", { min: 20, max: 40 }),
      { ...claim("fee", fee(1000, "adult", "person")), scope: "adult" },
      { ...claim("fee", fee(0, "child", "person")), scope: "child" },
      { ...claim("fee", fee(500, "all", "group")), scope: "guide" },
    ],
  }));
  const legs = [["station", "a"], ["station", "b"], ["a", "b"], ["b", "a"], ["a", "station"], ["b", "station"]]
    .map(([from, to]) => ({ from, to, facts: [claim("road_minutes", 15), claim("transport_fee", fee(200, "all", "vehicle"))] }));
  return planningCatalog({ places, legs });
}

it("waits for opening, charges people, groups and cars and replaces provisional returns", async () => {
  const plan = await schedule(example(), input, async () => ["a", "b"]);
  expect(plan.days[0].stops.map(s => [s.id, s.arrival, s.visitStart, s.departure])).toEqual([
    ["a", "09:15", "09:30", "10:00"], ["b", "10:15", "10:15", "10:45"],
  ]);
  expect(plan.days[0].returnDrive?.arrival).toBe("11:00");
  expect(plan.knownPaise).toBe(6200);
  expect(plan.completeCosts).toBe(true);
  expect(plan.days[0].stops[0].timingSources).toContainEqual(source);
});

it("uses the same fallback for an exception, duplicate, unknown ID and invalid format", async () => {
  for (const selector of [async () => { throw new Error("offline"); }, async () => ["a", "a"],
    async () => ["a", "unknown"], async () => ({ ids: ["a"] })]) {
    const result = await schedule(example(), input, selector);
    expect(result.days[0].stops.map(s => s.id)).toEqual(["b", "a"]);
    expect(result.knownPaise).toBe(6200);
  }
});

it("times out a stalled selector and does not send incomplete or closed spots", async () => {
  vi.useFakeTimers();
  try {
    const catalog = example();
    catalog.spots[0].closures.push({ value: { from: input.startDate, to: input.startDate }, source });
    const selector = vi.fn(() => new Promise<never>(() => {}));
    const pending = schedule(catalog, input, selector);
    await vi.advanceTimersByTimeAsync(3001);
    expect((await pending).days[0].stops.map(s => s.id)).toEqual(["b"]);
    expect(selector).toHaveBeenCalledWith([{ id: "b", name: "b", category: "art" }], ["art"], expect.any(AbortSignal));
  } finally { vi.useRealTimers(); }
});

it("respects closures, seasonal hours, last entry and the requested return deadline", async () => {
  const catalog = example();
  catalog.spots[0].closedDays.push({ value: ["sat"], source });
  catalog.spots[1].windows.push({ value: {
    dates: { from: input.startDate, to: input.startDate }, starts: "11:00", ends: "13:00",
  }, source });
  catalog.spots[1].lastEntry.push({ value: "10:30", source });
  const plan = await schedule(catalog, { ...input, days: 2, end: "10:15" });
  expect(plan.days.map(day => day.stops.map(s => s.id))).toEqual([[], ["b"]]);
  expect(plan.days[1].returnDrive?.arrival).toBe("10:15");
  expect(plan.unscheduled[0].id).toBe("a");
});

it("does not substitute a reverse route or turn an unknown price into free entry", async () => {
  const catalog = example();
  catalog.routes = catalog.routes.filter(r => r.from !== "a" || r.to !== "station");
  catalog.spots[1].fees = [];
  const result = await schedule(catalog, input);
  expect(result.unscheduled[0].reason).toMatch(/Return driving/);
  expect(result.days[0].stops[0].entry.knownPaise).toBeNull();
  expect(result.completeCosts).toBe(false);
  expect(result.knownPaise).toBe(800);
  const oneWay = await schedule(catalog, { ...input, returnToOrigin: false });
  expect(oneWay.days[0].stops).toHaveLength(2);
  expect(oneWay.days[0].returnDrive).toBeNull();
});

it("limits the budget over the whole trip and keeps a verified zero", async () => {
  const catalog = example();
  catalog.spots[0].fees = [{ value: fee(0, "all", "person"), source }];
  const plan = await schedule(catalog, { ...input, days: 2, budgetPaise: 3299 });
  expect(plan.days[0].stops[0].entry.knownPaise).toBe(0);
  expect(plan.knownPaise).toBe(800);
  expect(plan.unscheduled[0].reason).toMatch(/budget/);
});

it("validates the request and starting point and explains missing data over HTTP", async () => {
  const catalog = example();
  catalog.spots[0].entrance = null;
  catalog.spots[1].duration = [];
  const app = buildApp(undefined, async () => catalog);
  try {
    const post = (payload: object) => app.inject({ method: "POST", url: "/api/v1/plan", payload });
    for (const invalid of [{ days: 4 }, { end: input.start }, { originId: "unknown" }, { ids: ["b"] }]) {
      expect((await post({ ...input, ...invalid })).statusCode).toBe(400);
    }
    const response = await post(input);
    expect(response.statusCode).toBe(200);
    expect(response.json().knownPaise).toBeNull();
    expect(response.json().unscheduled).toMatchObject([{ reason: expect.stringContaining("entrance") },
      { reason: expect.stringContaining("duration") }]);
  } finally { await app.close(); }
});
