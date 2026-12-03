export interface HazardActivityAttribution { text: string; url: string }
export interface WildfireHotspot {
  id: string;
  lat: number;
  lng: number;
  observedAt: string;
  distanceKm: number;
  confidence: 'low' | 'nominal' | 'high';
  /** Fire radiative power, megawatts; not fire size or an air temperature. */
  fireRadiativePowerMW: number | null;
  satellite: string;
  instrument: string;
}
export interface WildfireData {
  kind: 'wildfires';
  query: { lat: number; lng: number; radiusKm: number; startTime: string; endTime: string; source: string; dayRange: number };
  hotspots: WildfireHotspot[];
  returnedCount: number;
  truncated: boolean;
  latestObservationAt: string | null;
  coverage: string;
  attribution: HazardActivityAttribution;
}
export interface VolcanoReport {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  distanceKm: number;
  issuedAt: string;
  reportPeriod: string;
  activity: string;
  description: string;
  url: string;
}
export interface VolcanoData {
  kind: 'volcanoes';
  query: { lat: number; lng: number; radiusKm: number };
  reports: VolcanoReport[];
  feedIssuedAt: string;
  feedRetrievedAt: string;
  stale: boolean;
  coverage: string;
  attribution: HazardActivityAttribution;
}
