import { z } from "zod";
import { fetchProviderJson, type ProviderHttpOptions } from "../../lib/http.js";

const measurement = z.number().nonnegative().nullable();
const responseSchema = z.object({
  current_units: z.object({
    time: z.literal("unixtime"), us_aqi: z.literal("USAQI"),
    pm2_5: z.literal("μg/m³"), pm10: z.literal("μg/m³"),
    ozone: z.literal("μg/m³"), nitrogen_dioxide: z.literal("μg/m³"),
  }),
  current: z.object({
    time: z.number().int().nonnegative().max(253402300799),
    us_aqi: measurement, pm2_5: measurement, pm10: measurement,
    ozone: measurement, nitrogen_dioxide: measurement,
  }),
});

/** Keyless global CAMS air-quality model. No automatic retries or station claims. */
export async function fetchOpenMeteoAirQuality(lat: number, lng: number, options: ProviderHttpOptions = {}) {
  z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse({ lat, lng });
  const url = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  for (const [key, value] of Object.entries({
    latitude: String(lat), longitude: String(lng),
    current: "us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide", timeformat: "unixtime", timezone: "GMT",
  })) url.searchParams.set(key, value);
  return responseSchema.parse(await fetchProviderJson(url, options)).current;
}
