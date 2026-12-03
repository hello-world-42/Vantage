// Data shape inside the hazards card's ModuleResult (`result.data` when status is "ok").
// Times are ISO 8601 strings in UTC. Distances are kilometres.
import type { SourceResult } from "./sources";
import type { EarthquakeData } from "./earthquakes";
import type { VolcanoData, WildfireData } from "./hazardActivity";

/* ───────────────────────── Hazards ───────────────────────── */

/** One active NWS alert (US only). */
export interface HazardAlert {
  id: string;
  event: string;
  headline: string | null;
  severity: string;
  urgency: string;
  certainty: string;
  areaDesc: string;
  description: string;
  instruction: string | null;
  sent: string;
  effective: string;
  onset: string | null;
  expires: string;
  ends: string | null;
}

/**
 * One key per hazard source. A key is missing when that source isn't built yet.
 * Add a key here when a new hazard source is added to hazards.service.ts.
 */
export interface HazardsData {
  /** NWS severe-weather alerts. not_applicable outside the US. */
  alerts?: SourceResult<HazardAlert[]>;
  /** USGS earthquakes within 500 km in the last 7 days (worldwide). */
  earthquakes?: SourceResult<EarthquakeData>;
  /** NASA FIRMS satellite fire detections within 50 km, today and yesterday (UTC). */
  fires?: SourceResult<WildfireData>;
  /** Smithsonian / USGS weekly volcano reports within 300 km. */
  volcanoes?: SourceResult<VolcanoData>;
}
