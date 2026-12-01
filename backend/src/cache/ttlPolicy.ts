// How long aggregated module results stay cached.
import type { ModuleId } from "@vantage/shared";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const TTL_SECONDS: Record<ModuleId, number> = {
  hazards: 5 * MINUTE, //       alerts and quakes change quickly
  earthquakes: 5 * MINUTE,
  wildfires: 15 * MINUTE,
  volcanoes: 0, //           cache the global weekly feed before filtering per cell
  weather: 10 * MINUTE,
  airQuality: 30 * MINUTE,
  ocean: 30 * MINUTE,
  space: 0, //               the service caches its feeds independently and rechecks source switches
  astronomy: 6 * HOUR, //       sun/moon times barely change within a day
  skyConditions: 0, //       grids stay in memory; recheck each source switch per request
};
