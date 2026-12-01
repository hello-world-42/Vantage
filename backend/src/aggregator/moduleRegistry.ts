// The list of data modules the dashboard shows. Each entry says what the module is,
// how widely its data applies, how long to cache it, and how to fetch it.
//
// To add a module: write its client in backend/src/modules/<area>/, then add one entry here
// that adapts the client's output to a ProviderOutcome. The aggregator handles caching,
// timeouts, errors and the disabled check, so module code never has to.
import type { GridCell, ModuleId } from "@vantage/shared";
import { TTL_SECONDS } from "../cache/ttlPolicy.js";
import { createVolcanoClient } from "../modules/hazards/gvpVolcano.client.js";
import { fetchWildfires } from "../modules/hazards/nasaFirms.client.js";
import { fetchNwsAlerts } from "../modules/hazards/nwsAlerts.client.js";
import type { HazardsData } from "@vantage/shared/modules/hazards";
export type { HazardsData } from "@vantage/shared/modules/hazards";
import { fetchWeather } from "../modules/weather/weather.service.js";
import { fetchEarthquakes } from "../modules/hazards/hazards.service.js";
import { fetchAirQuality } from "../modules/airQuality/airQuality.service.js";
import { fetchAstronomy } from "../modules/astronomy/astronomy.service.js";
import { createSpaceCache, fetchSpace } from "../modules/space/space.service.js";
import { fetchSkyConditions } from "../modules/staticData/staticData.service.js";
import { fetchOcean } from "../modules/ocean/ocean.service.js";

/**
 * - cell:     data differs per grid cell (weather, air quality). Cached per cell.
 * - global:   one list for the whole world (launches, volcanoes). Cached under one key,
 *             filtered by distance inside the module.
 * - us-only:  only applies inside the US (NWS). Cached per cell and country.
 */
export type ModuleScope = "cell" | "global" | "us-only";

/** What every module's fetch receives. Upstream calls use the cell center, not the raw click. */
export interface LocationContext {
  query: { lat: number; lng: number };
  cell: GridCell;
  countryCode: string | null;
  /** Aborts when the aggregator's per-module timeout fires. */
  signal: AbortSignal;
}

/** What a module's fetch returns. Throwing means "error"; the aggregator converts it. */
export type ProviderOutcome<T> =
  | { status: "ok"; source: string; data: T }
  | { status: "not_applicable"; source?: string; reason: string };

export interface ModuleDefinition<T = unknown> {
  id: ModuleId;
  /** Human-readable name used in user-facing error messages, e.g. "Hazard alerts". */
  label: string;
  scope: ModuleScope;
  ttlSeconds: number;
  fetch(context: LocationContext): Promise<ProviderOutcome<T>>;
}

/** Settings the registry needs from env. Passed in so modules never read process.env. */
export interface RegistryConfig {
  nwsUserAgent?: string;
  n2yoApiKey?: string;
  firmsMapKey?: string;
  firmsSource?: string;
  isSourceEnabled?: (source: string) => Promise<boolean>;
}

/* ───────────────────────── Modules ───────────────────────── */

/**
 * NWS severe-weather alerts. Worldwide earthquakes have an independent module
 * so country coverage and alert failures cannot hide USGS results.
 * NWS client: backend/src/modules/hazards/nwsAlerts.client.ts (Mohammed).
 */
function hazardsModule(config: RegistryConfig): ModuleDefinition<HazardsData> {
  return {
    id: "hazards",
    label: "Hazard alerts",
    scope: "us-only",
    ttlSeconds: TTL_SECONDS.hazards,
    async fetch({ cell, countryCode, signal }) {
      if (!countryCode) {
        return {
          status: "not_applicable",
          source: "NWS",
          reason: "Country unknown for this location, so US severe-weather alerts can't be checked.",
        };
      }
      if (countryCode !== "US") {
        return { status: "not_applicable", source: "NWS", reason: "NWS severe-weather alerts cover US locations only." };
      }
      if (!config.nwsUserAgent) {
        return { status: "not_applicable", source: "NWS", reason: "US severe-weather alerts are not configured on this server." };
      }
      const result = await fetchNwsAlerts(
        { lat: cell.lat, lng: cell.lng, countryCode },
        { userAgent: config.nwsUserAgent, signal },
      );
      return result.status === "ok"
        ? { status: "ok", source: result.source, data: { alerts: result.alerts } }
        : result;
    },
  };
}

/** Builds the active module list. Order here is the order modules appear in the response. */
export function createModuleRegistry(config: RegistryConfig): ModuleDefinition[] {
  const spaceCache = createSpaceCache();
  const fetchVolcanoes = createVolcanoClient();
  return [
    {
      id: "weather", label: "Weather", scope: "cell", ttlSeconds: TTL_SECONDS.weather,
      fetch: ({ cell, signal }) => fetchWeather(cell.lat, cell.lng, { signal }),
    },
    {
      id: "airQuality", label: "Air quality", scope: "cell", ttlSeconds: TTL_SECONDS.airQuality,
      fetch: ({ cell, signal }) => fetchAirQuality(cell.lat, cell.lng, { signal }),
    },
    {
      id: "earthquakes", label: "Earthquakes", scope: "cell", ttlSeconds: TTL_SECONDS.earthquakes,
      fetch: ({ cell, signal }) => fetchEarthquakes(cell.lat, cell.lng, { signal }),
    },
    hazardsModule(config),
    {
      id: "wildfires", label: "Satellite fire detections", scope: "cell", ttlSeconds: TTL_SECONDS.wildfires,
      fetch: ({ cell, signal }) => fetchWildfires(cell.lat, cell.lng, {
        mapKey: config.firmsMapKey,
        source: config.firmsSource,
        signal,
      }),
    },
    {
      id: "volcanoes", label: "Volcano reports", scope: "cell", ttlSeconds: TTL_SECONDS.volcanoes,
      fetch: ({ cell, signal }) => fetchVolcanoes(cell.lat, cell.lng, { signal }),
    },
    {
      id: "astronomy", label: "Astronomy", scope: "cell", ttlSeconds: TTL_SECONDS.astronomy,
      fetch: ({ cell }) => fetchAstronomy(cell.lat, cell.lng),
    },
    {
      id: "space", label: "Space", scope: "cell", ttlSeconds: TTL_SECONDS.space,
      async fetch({ cell, signal }) {
        const [satellites, launches, aurora] = await Promise.all([
          config.isSourceEnabled?.("N2YO"),
          config.isSourceEnabled?.("Launch Library 2"),
          config.isSourceEnabled?.("NOAA SWPC"),
        ]);
        return fetchSpace(cell.lat, cell.lng, {
          n2yoApiKey: config.n2yoApiKey,
          enabled: { satellites, launches, aurora },
          cache: spaceCache,
          signal,
        });
      },
    },
    {
      id: "ocean", label: "Ocean", scope: "cell", ttlSeconds: TTL_SECONDS.ocean,
      fetch: ({ cell, signal }) => fetchOcean(cell.lat, cell.lng, { signal }),
    },
    {
      id: "skyConditions", label: "Sky conditions", scope: "cell", ttlSeconds: TTL_SECONDS.skyConditions,
      async fetch({ cell }) {
        const [lightPollution, population] = await Promise.all([
          config.isSourceEnabled?.("VIIRS"),
          config.isSourceEnabled?.("SEDAC"),
        ]);
        return fetchSkyConditions(cell.lat, cell.lng, { enabled: { lightPollution, population } });
      },
    },
  ];
}
