import { z } from "zod";

const text = z.string().trim().min(1);
const key = text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use a stable lowercase key with hyphens.");
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM.");
const date = z.iso.date();
const locale = z.literal("en");
const wholeNumber = z.number().int().nonnegative().max(2_147_483_647);
const positiveNumber = wholeNumber.min(1);
const position = text.regex(/^\d+$/).transform(Number).pipe(positiveNumber);

const sourceLabel = "source_label";
const verifiedAt = "verified_at";
const verifiedBy = "verified_by";
const provenance = {
  [sourceLabel]: z.union([text, z.literal("").transform(() => null)]),
  source_url: z.union([z.url({ protocol: /^https?$/ }), z.literal("").transform(() => null)]),
  [verifiedAt]: z.union([date, z.literal("").transform(() => null)]),
  [verifiedBy]: z.union([text, z.literal("").transform(() => null)]),
  observed_on: z.union([date, z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/), z.literal("").transform(() => null)]),
};
const requiredProvenance = {
  ...provenance,
  source_label: text,
  verified_at: date,
  verified_by: text,
};

const coordinates = z.strictObject({
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
});
const fee = z.strictObject({
  amount_paise: wholeNumber,
  visitor_class: key,
  per: z.enum(["person", "group", "vehicle"]),
});
const hours = z.strictObject({
  weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
  opens: time,
  closes: time,
}).refine(({ opens, closes }) => opens < closes, "Opening must precede closing on the same day.");
const openingHours = z.array(hours).min(1).refine((intervals) => {
  const ordered = [...intervals].sort((first, second) =>
    first.weekday.localeCompare(second.weekday) || first.opens.localeCompare(second.opens));
  return ordered.every((interval, index) => {
    const previous = ordered[index - 1];
    return !previous || previous.weekday !== interval.weekday || previous.closes <= interval.opens;
  });
}, "Opening intervals on the same weekday cannot overlap.");
const dateRange = z.strictObject({ from: date, to: date })
  .refine(({ from, to }) => from <= to, "The start date must be on or before the end date.");

export const placeValues = {
  name: text,
  category: text,
  entrance_coordinates: coordinates,
  site_coordinates: coordinates,
  fee,
  opening_hours: openingHours,
  last_entry: time,
  weekly_closed_days: z.array(hours.shape.weekday),
  closed_dates: dateRange,
  best_season: text,
  preferred_visit_window: z.strictObject({ dates: dateRange, starts: time, ends: time })
    .refine(({ starts, ends }) => starts < ends, "Window start must precede its end."),
  visit_duration_minutes: z.strictObject({ min: positiveNumber, max: positiveNumber })
    .refine(({ min, max }) => min <= max, "Minimum duration must be at most the maximum."),
  nearest_bus_stand: key,
  nearest_railway_station: key,
  nearest_airport: key,
};
export const legValues = {
  road_minutes: positiveNumber,
  distance_metres: wholeNumber,
  transport_fee: fee,
};
const plainTextFacts = new Set(["name", "category", "last_entry", "best_season",
  "nearest_bus_stand", "nearest_railway_station", "nearest_airport"]);

const factColumns = {
  id: key,
  fact_key: text,
  scope: key,
  value: z.string().trim(),
  ...provenance,
  action: z.enum(["", "upsert", "clear"]).transform((action) => action || "upsert"),
};

const placeFactColumns = z.strictObject({ ...factColumns, place_id: key });
const legFactColumns = z.strictObject({ ...factColumns, leg_id: key });

function parseFactValue(
  row: z.infer<typeof placeFactColumns> | z.infer<typeof legFactColumns>,
  types: Readonly<Record<string, z.ZodType>>,
  context: z.RefinementCtx,
): unknown {
  if (!Object.hasOwn(types, row.fact_key)) {
    context.addIssue({ code: "custom", path: ["fact_key"], message: "Unknown fact key." });
    return z.NEVER;
  }
  if (row.action === "clear" && row.value) {
    context.addIssue({ code: "custom", path: ["value"], message: "Leave the value blank when clearing a fact." });
  }
  if (!row.value) return null;

  for (const field of [sourceLabel, verifiedAt, verifiedBy] as const) {
    if (!row[field]) context.addIssue({ code: "custom", path: [field], message: "Required for a populated fact." });
  }

  let value: unknown = row.value;
  if (!plainTextFacts.has(row.fact_key)) {
    try {
      value = JSON.parse(row.value);
    } catch {
      context.addIssue({ code: "custom", path: ["value"], message: "Enter valid JSON for this fact key." });
      return z.NEVER;
    }
  }

  const result = types[row.fact_key].safeParse(value);
  if (!result.success) {
    for (const issue of result.error.issues) {
      context.addIssue({ code: "custom", path: ["value", ...issue.path], message: issue.message });
    }
    return z.NEVER;
  }
  return result.data;
}

export const workbookTabs = {
  places: z.strictObject({ id: key, district_key: z.literal("chandrapur"), kind: z.enum(["spot", "bus_stand", "railway_station", "airport"]) }),
  place_facts: placeFactColumns.transform((row, context) => ({ ...row, value: parseFactValue(row, placeValues, context) })),
  story_blocks: z.strictObject({ id: key, place_id: key, position, locale, text, ...requiredProvenance }),
  travel_legs: z.strictObject({ id: key, from_place_id: key, to_place_id: key, mode: z.enum(["car", "walk"]) })
    .refine((row) => row.from_place_id !== row.to_place_id, { path: ["to_place_id"], message: "Choose different endpoints." }),
  leg_facts: legFactColumns.transform((row, context) => ({ ...row, value: parseFactValue(row, legValues, context) })),
  photos: z.strictObject({
    id: key, place_id: key,
    asset_path: text.regex(/^\/photos\/(?:[\w-]+\/)*[\w-]+\.(?:jpe?g|png|webp|avif)$/i, "Use a static image path under /photos/."),
    caption: text, creator: text, permission_ref: text, credit: text, ...requiredProvenance,
  }),
  trails: z.strictObject({ id: key, title: text, locale, edition: position }),
  trail_stops: z.strictObject({
    id: key, trail_id: key, position, place_id: key,
    story_block_ids: text.transform((value) => value.split(" ").filter(Boolean)).pipe(z.array(key).min(1)),
  }),
};

export type WorkbookTab = keyof typeof workbookTabs;

const sourceColumns = ["source_label", "source_url", "verified_at", "verified_by", "observed_on"] as const;
export const workbookHeaders = {
  places: ["id", "district_key", "kind"],
  place_facts: ["id", "place_id", "fact_key", "scope", "value", ...sourceColumns, "action"],
  story_blocks: ["id", "place_id", "position", "locale", "text", ...sourceColumns],
  travel_legs: ["id", "from_place_id", "to_place_id", "mode"],
  leg_facts: ["id", "leg_id", "fact_key", "scope", "value", ...sourceColumns, "action"],
  photos: ["id", "place_id", "asset_path", "caption", "creator", "permission_ref", "credit", ...sourceColumns],
  trails: ["id", "title", "locale", "edition"],
  trail_stops: ["id", "trail_id", "position", "place_id", "story_block_ids"],
} as const satisfies Record<WorkbookTab, readonly string[]>;
