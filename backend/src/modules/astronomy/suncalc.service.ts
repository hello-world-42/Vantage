import SunCalc from "suncalc";
import type { AstronomyData } from "@vantage/shared/modules/astronomy";

const iso = (date: Date | undefined): string | null =>
  date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
const fraction = (value: number): number | null => Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;

/** Approximate astronomical calculations, not observations. No API requests or credentials. */
export function calculateAstronomy(lat: number, lng: number, now = new Date()): AstronomyData {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !Number.isFinite(now.getTime())) {
    throw new Error("Invalid astronomy coordinates or date.");
  }
  // Select the solar cycle around noon at this longitude on the reference UTC date.
  // Use explicit UTC operations so the server's timezone cannot change the results.
  const solarDate = new Date(now);
  solarDate.setUTCHours(12, 0, 0, 0);
  solarDate.setTime(solarDate.getTime() - lng / 360 * 86_400_000);
  const sun = SunCalc.getTimes(solarDate, lat, lng);
  const moon = SunCalc.getMoonTimes(now, lat, lng, true);
  const illumination = SunCalc.getMoonIllumination(now);
  return {
    calculatedAt: now.toISOString(), dateUtc: now.toISOString().slice(0, 10),
    sunrise: iso(sun.sunrise), sunset: iso(sun.sunset), solarNoon: iso(sun.solarNoon),
    dawn: iso(sun.dawn), dusk: iso(sun.dusk), moonrise: iso(moon.rise), moonset: iso(moon.set),
    moonAlwaysUp: moon.alwaysUp === true, moonAlwaysDown: moon.alwaysDown === true,
    moonIlluminatedFraction: fraction(illumination.fraction), moonPhase: fraction(illumination.phase),
  };
}
