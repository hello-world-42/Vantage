import type { OceanData } from "@vantage/shared/modules/ocean";
import type { ProviderOutcome } from "../../aggregator/moduleRegistry.js";
import type { ProviderHttpOptions } from "../../lib/http.js";
import { fetchOpenMeteoMarine } from "./openMeteoMarine.client.js";

export async function fetchOcean(lat: number, lng: number, options: ProviderHttpOptions = {}): Promise<ProviderOutcome<OceanData>> {
  const current = await fetchOpenMeteoMarine(lat, lng, options);
  if ([current.wave_height, current.wave_direction, current.wave_period].every((value) => value === null)) {
    return { status: "not_applicable", source: "Open-Meteo Marine", reason: "No marine wave data covers this grid cell (usually an inland location)." };
  }
  return { status: "ok", source: "Open-Meteo Marine", data: {
    validAt: new Date(current.time * 1000).toISOString(), waveHeight: current.wave_height,
    waveDirection: current.wave_direction, wavePeriod: current.wave_period,
    units: { waveHeight: "m", waveDirection: "°", wavePeriod: "s" },
  } };
}
