import { z } from "zod";
import { fetchProviderJson, type ProviderHttpOptions } from "../../lib/http.js";

const responseSchema = z.object({
  current_units: z.object({ time: z.literal("unixtime"), wave_height: z.literal("m"), wave_direction: z.literal("°"), wave_period: z.literal("s") }),
  current: z.object({
    time: z.number().int().nonnegative().max(253402300799),
    wave_height: z.number().nonnegative().nullable(),
    wave_direction: z.number().min(0).max(360).nullable(), wave_period: z.number().nonnegative().nullable(),
  }),
});

export async function fetchOpenMeteoMarine(lat: number, lng: number, options: ProviderHttpOptions = {}) {
  z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).parse({ lat, lng });
  const url = new URL("https://marine-api.open-meteo.com/v1/marine");
  for (const [key, value] of Object.entries({
    latitude: String(lat), longitude: String(lng), current: "wave_height,wave_direction,wave_period",
    timeformat: "unixtime", timezone: "GMT", cell_selection: "nearest",
  })) url.searchParams.set(key, value);
  return responseSchema.parse(await fetchProviderJson(url, options)).current;
}
