import { z } from "zod";
import { sourceSchema, spotIdSchema } from "./catalog";

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const money = z.int().nonnegative();
const namedPlace = z.object({ id: spotIdSchema, name: z.string().min(1), source: sourceSchema });
export const optionsSchema = z.object({
  origins: z.array(namedPlace),
  categories: z.array(z.string()),
  classes: z.array(spotIdSchema),
});

export const planInputSchema = z.strictObject({
  startDate: z.iso.date().max(10),
  days: z.int().min(1).max(3),
  originId: spotIdSchema.nullable(),
  start: time,
  end: time,
  returnToOrigin: z.boolean(),
  visitors: z.array(z.strictObject({ visitorClass: spotIdSchema, count: z.int().min(1).max(1000) })).min(1).max(50),
  vehicles: z.int().min(1).max(1000),
  budgetPaise: money.nullable(),
  pace: z.enum(["relaxed", "steady", "quick"]),
  interests: z.array(z.string().trim().min(1).max(150)).max(50),
}).refine(v => v.start < v.end, "Choose an end time later than the start time.")
  .refine(v => new Set(v.visitors.map(item => item.visitorClass)).size === v.visitors.length,
    "Enter each visitor class once.")
  .refine(v => v.startDate <= "9999-12-29", "Choose an earlier date.");

const estimate = z.object({
  knownPaise: money.nullable(),
  missing: z.array(z.string()),
  sources: z.array(sourceSchema),
});
const drive = z.object({ minutes: z.int().positive(), source: sourceSchema, cost: estimate });
const visit = namedPlace.extend({
  drive: drive.nullable(),
  arrival: time,
  visitStart: time,
  departure: time,
  entry: estimate,
  timingSources: z.array(sourceSchema),
});
export const planSchema = z.object({
  days: z.array(z.object({
    date: z.iso.date(),
    stops: z.array(visit),
    returnDrive: drive.extend({ arrival: time }).nullable(),
  })),
  unscheduled: z.array(namedPlace.extend({ reason: z.string() })),
  knownPaise: money.nullable(),
  completeCosts: z.boolean(),
  calculatedAt: z.iso.datetime(),
});
export type PlanInput = z.infer<typeof planInputSchema>;
export type Plan = z.infer<typeof planSchema>;
export type PlanOptions = z.infer<typeof optionsSchema>;
export type Estimate = z.infer<typeof estimate>;
export type Source = z.infer<typeof sourceSchema>;
