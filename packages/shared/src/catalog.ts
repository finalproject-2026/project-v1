import { z } from "zod";

export const spotIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const sourceSchema = z.object({
  label: z.string(),
  url: z.string().nullable(),
  verifiedAt: z.iso.date(),
});

export const coordinatesSchema = z.object({
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
});

const coordinateParameter = z.string().trim().regex(/^-?(?:\d+(?:\.\d*)?|\.\d+)$/).transform(Number);
export const nearbyQuerySchema = z.strictObject({
  longitude: coordinateParameter.pipe(coordinatesSchema.shape.longitude),
  latitude: coordinateParameter.pipe(coordinatesSchema.shape.latitude),
});

export const spotMarkerSchema = z.object({
  id: spotIdSchema,
  name: z.string(),
  category: z.string().nullable(),
  coordinates: coordinatesSchema,
});

export const spotListSchema = z.object({ spots: z.array(spotMarkerSchema) });
export const nearbyListSchema = z.object({
  spots: z.array(spotMarkerSchema.extend({ distanceMetres: z.number().nonnegative() })),
});
export const spotDetailSchema = spotMarkerSchema.extend({
  narrationEnabled: z.boolean().optional(),
  coordinateKind: z.enum(["entrance", "site"]),
  story: z.array(z.object({ text: z.string(), source: sourceSchema })),
  stations: z.array(z.object({
    kind: z.enum(["airport", "railway_station", "bus_stand"]),
    source: sourceSchema,
    name: z.object({ value: z.string(), source: sourceSchema }).nullable(),
    distance: z.object({ metres: z.int().nonnegative(), source: sourceSchema }).nullable(),
  })).default([]),
  facts: z.array(z.object({
    key: z.string(),
    scope: z.string(),
    value: z.unknown(),
    source: sourceSchema,
  })),
  photos: z.array(z.object({
    assetPath: z.string(),
    caption: z.string(),
    credit: z.string(),
    source: sourceSchema,
  })),
});

export type SpotMarker = z.infer<typeof spotMarkerSchema>;
export type SpotDetail = z.infer<typeof spotDetailSchema>;
export type Coordinates = z.infer<typeof coordinatesSchema>;
export type NearbySpot = z.infer<typeof nearbyListSchema>["spots"][number];
