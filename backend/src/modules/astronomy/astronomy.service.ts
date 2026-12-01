import { calculateAstronomy } from "./suncalc.service.js";

export async function fetchAstronomy(lat: number, lng: number) {
  return { status: "ok" as const, source: "SunCalc (calculated)", data: calculateAstronomy(lat, lng) };
}
