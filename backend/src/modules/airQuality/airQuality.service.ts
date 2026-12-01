import type { AirQualityData } from "@vantage/shared/modules/airQuality";
import type { ProviderOutcome } from "../../aggregator/moduleRegistry.js";
import type { ProviderHttpOptions } from "../../lib/http.js";
import { fetchOpenMeteoAirQuality } from "./openMeteoAirQuality.client.js";

export async function fetchAirQuality(lat: number, lng: number, options: ProviderHttpOptions = {}): Promise<ProviderOutcome<AirQualityData>> {
  const current = await fetchOpenMeteoAirQuality(lat, lng, options);
  if ([current.us_aqi, current.pm2_5, current.pm10, current.ozone, current.nitrogen_dioxide].every((value) => value === null)) {
    return { status: "not_applicable", source: "Open-Meteo / CAMS", reason: "Air-quality model data is unavailable for this location." };
  }
  return { status: "ok", source: "Open-Meteo / CAMS", data: {
    validAt: new Date(current.time * 1000).toISOString(), usAqi: current.us_aqi,
    pm2_5: current.pm2_5, pm10: current.pm10, ozone: current.ozone, nitrogenDioxide: current.nitrogen_dioxide,
    units: { pollutants: "μg/m³" },
  } };
}
