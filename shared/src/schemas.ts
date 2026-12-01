// zod schemas for validating request input. Shared so the frontend can reuse them.
import { z } from "zod";

/** Only a single nonblank scalar can be a coordinate; Number('')/Number(['1']) are misleading. */
const coordinate = (min: number, max: number) => z.preprocess(
  (value) => typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? value : undefined,
  z.coerce.number().min(min).max(max),
);

/** Query for GET /api/location. Query-string values arrive as strings, so numbers are coerced. */
export const locationQuerySchema = z.object({
  lat: coordinate(-90, 90),
  lng: coordinate(-180, 180),
  /** Optional ISO country code when the caller already knows it (e.g. from a search result). */
  country: z
    .string()
    .trim()
    .regex(/^[a-z]{2}$/i, "country must be a two-letter ISO code")
    .transform((value) => value.toUpperCase())
    .optional(),
});
export type LocationQuery = z.infer<typeof locationQuerySchema>;

/** Query for GET /api/geocode */
export const geocodeQuerySchema = z.object({
  q: z.string().trim().min(1, "q is required").max(200),
});
export type GeocodeQuery = z.infer<typeof geocodeQuerySchema>;
