import type { ModuleResult } from "../contract.js";

export interface SatellitePass {
  startAt: string;
  peakAt: string;
  endAt: string;
  maxElevationDeg: number;
  startDirection: string;
  endDirection: string;
  visibleDurationSeconds: number;
  magnitude: number | null;
}

/** ISS predictions only; no claim to list every satellite over a location. */
export interface SatelliteData {
  satelliteId: 25544;
  satelliteName: string;
  observer: { lat: number; lng: number; altitudeM: 0 };
  predictionDays: 2;
  minimumVisibilitySeconds: 60;
  passes: SatellitePass[];
  attributionUrl: string;
}

export interface SpaceLaunch {
  id: string;
  name: string;
  net: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  status: string;
  provider: string | null;
  pad: string;
  location: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
}

/** First 100 upcoming launches globally; up to five nearest known pads are shown. */
export interface LaunchData {
  launches: SpaceLaunch[];
  globalListCount: number;
  possiblyTruncated: boolean;
  attributionUrl: string;
}

/** Nearest OVATION model grid cell, not a guarantee of a visible aurora. */
export interface AuroraData {
  observationTime: string;
  forecastTime: string;
  probabilityPercent: number;
  sample: { lat: number; lng: number; distanceKm: number };
  attributionUrl: string;
}

/** Each source fails, caches, and can be disabled independently. */
export interface SpaceData {
  satellites: ModuleResult<SatelliteData>;
  launches: ModuleResult<LaunchData>;
  aurora: ModuleResult<AuroraData>;
}
