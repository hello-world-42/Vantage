import type { GeocodingOptions } from "./mapboxGeocoding.client.js";
import { reverseGeocode, reverseGeocodeLocation } from "./mapboxReverseGeocoding.client.js";
import { createSingleflight } from "../../lib/singleflight.js";

/**
 * Builds the existing aggregator's resolveCountry(lat, lng) callback.
 * The integration owner supplies the configured token and wires this callback in app.ts.
 * Factory creation performs no requests; failures remain typed GeocodingErrors for the
 * aggregator's existing error isolation. Caching and integration stay with that owner.
 */
export function createCountryResolver(
  accessToken: string,
  options: GeocodingOptions = {},
): (lat: number, lng: number) => Promise<string | null> {
  return (lat, lng) => reverseGeocode(lat, lng, accessToken, options);
}

/** Share concurrent lookups without persisting Mapbox's temporary geocoding results. */
export function createLocationResolver(accessToken: string, options: GeocodingOptions = {}) {
  const flight = createSingleflight();
  return (lat: number, lng: number) => flight.run(`${lat}:${lng}`, () => reverseGeocodeLocation(lat, lng, accessToken, options));
}
