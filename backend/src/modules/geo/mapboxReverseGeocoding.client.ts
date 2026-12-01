import { z } from "zod";
import type { LocationInfo } from "@vantage/shared";
import { GeocodingError, type GeocodingOptions } from "./mapboxGeocoding.client.js";

const coordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
const countryCodeSchema = z.string().trim().regex(/^[a-z]{2}$/i).transform((value) => value.toUpperCase());
const responseSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({
    type: z.literal("Feature"),
    properties: z.object({
      feature_type: z.literal("country"),
      context: z.object({
        country: z.object({
          country_code: countryCodeSchema.nullish(),
        }).nullish(),
      }).nullish(),
    }),
  })),
});

/**
 * Shared bounded transport for Mapbox reverse lookups.
 * Credentials are passed explicitly; no environment values or files are read here.
 * https://docs.mapbox.com/api/search/geocoding/#reverse-geocoding
 */
async function requestReverse(
  lat: number,
  lng: number,
  accessToken: string,
  options: GeocodingOptions = {},
  types = "country",
): Promise<unknown> {
  if (!coordinatesSchema.safeParse({ lat, lng }).success) {
    throw new GeocodingError("invalid_input", "Provide valid latitude and longitude coordinates.");
  }
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw new GeocodingError("configuration", "Country lookup is not configured.");
  }
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new GeocodingError("configuration", "Geocoding timeout must be between 1 and 60000 milliseconds.");
  }

  const url = new URL("https://api.mapbox.com/search/geocode/v6/reverse");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set("types", types);
  // Mapbox accepts multiple types only when no explicit limit is supplied.
  if (types === "country") url.searchParams.set("limit", "1");
  url.searchParams.set("access_token", accessToken.trim());
  const signal = AbortSignal.timeout(timeoutMs);
  const transport = options.fetch ?? fetch;

  try {
    const response = await transport(url, { headers: { Accept: "application/json" }, signal });
    if (!response.ok) {
      throw new GeocodingError("http", `Mapbox country lookup failed (HTTP ${response.status}).`, response.status);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      if (signal.aborted) throw new GeocodingError("timeout", "Country lookup timed out.");
      throw new GeocodingError("invalid_response", "Mapbox returned unreadable country data.");
    }
    return body;
  } catch (error) {
    if (error instanceof GeocodingError) throw error;
    if (signal.aborted) throw new GeocodingError("timeout", "Country lookup timed out.");
    // Native fetch errors can contain request URLs. Do not expose or log them.
    throw new GeocodingError("network", "Could not reach the country lookup service.");
  }
}

/** Resolve only the country layer to an ISO code, preserving the standalone client contract. */
export async function reverseGeocode(lat: number, lng: number, accessToken: string, options: GeocodingOptions = {}): Promise<string | null> {
  const parsed = responseSchema.safeParse(await requestReverse(lat, lng, accessToken, options));
  if (!parsed.success) throw new GeocodingError("invalid_response", "Mapbox returned unexpected country data.");
  return parsed.data.features[0]?.properties.context?.country?.country_code ?? null;
}

const label = z.string().trim().min(1).nullish();
const namedContext = z.object({ name: label });
const locationSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({
    type: z.literal("Feature"),
    properties: z.object({
      feature_type: z.enum(["place", "region", "country"]),
      name: label, name_preferred: label,
      context: z.object({
        place: namedContext.nullish(), region: namedContext.nullish(),
        country: namedContext.extend({ country_code: countryCodeSchema.nullish() }).nullish(),
      }).nullish(),
    }),
  })),
});

/** One exact-point request for administrative context; no nearest-city or country guesses. */
export async function reverseGeocodeLocation(lat: number, lng: number, accessToken: string, options: GeocodingOptions = {}): Promise<LocationInfo | null> {
  const parsed = locationSchema.safeParse(await requestReverse(lat, lng, accessToken, options, "place,region,country"));
  if (!parsed.success) throw new GeocodingError("invalid_response", "Mapbox returned unexpected location data.");
  if (!parsed.data.features.length) return null;
  const properties = parsed.data.features.map((feature) => feature.properties);
  const nameFor = (type: "place" | "region" | "country") => {
    const feature = properties.find((value) => value.feature_type === type);
    const contextName = properties.find((value) => value.context?.[type]?.name)?.context?.[type]?.name;
    return feature?.name_preferred ?? feature?.name ?? contextName ?? null;
  };
  const city = nameFor("place");
  const region = nameFor("region");
  const country = nameFor("country");
  const countryCode = properties.find((value) => value.context?.country?.country_code)?.context?.country?.country_code ?? null;
  return { name: city ?? region ?? country, city, region, country, countryCode };
}
