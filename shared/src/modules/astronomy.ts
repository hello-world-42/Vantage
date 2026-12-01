/** Computed astronomical estimates. Missing rise/set events remain null (e.g. polar days). */
export interface AstronomyData {
  calculatedAt: string;
  dateUtc: string;
  sunrise: string | null;
  sunset: string | null;
  solarNoon: string | null;
  dawn: string | null;
  dusk: string | null;
  moonrise: string | null;
  moonset: string | null;
  moonAlwaysUp: boolean;
  moonAlwaysDown: boolean;
  moonIlluminatedFraction: number | null;
  moonPhase: number | null;
}
