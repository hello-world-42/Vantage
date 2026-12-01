import type { ModuleResult } from "@vantage/shared";
import type { AuroraData, LaunchData, SatelliteData, SpaceData, SpaceLaunch } from "@vantage/shared/modules/space";
import type { ProviderOutcome } from "../../aggregator/moduleRegistry.js";
import { fetchProviderJson, type ProviderHttpOptions } from "../../lib/http.js";
import { SpaceCache } from "./spaceCache.js";
export { SpaceCache, createSpaceCache } from "./spaceCache.js";

export interface SpaceOptions extends ProviderHttpOptions {
  n2yoApiKey?: string;
  enabled?: Partial<Record<"satellites" | "launches" | "aurora", boolean>>;
  now?: () => number;
  cache?: SpaceCache;
}

const sharedCache = new SpaceCache();
type Row = Record<string, unknown>;
function record(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid provider object.");
  return value as Row;
}
function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 1000) throw new Error("Invalid provider text.");
  return value;
}
function optionalText(value: unknown): string | null { return value == null ? null : text(value); }
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error("Invalid provider number.");
  return value;
}
function date(value: unknown): string {
  const input = text(value);
  if (!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(input) || !Number.isFinite(Date.parse(input))) throw new Error("Invalid provider time.");
  return new Date(input).toISOString();
}
function optionalDate(value: unknown): string | null { return value == null ? null : date(value); }
function unix(value: unknown): string { return new Date(number(value, 1, 253402300799) * 1000).toISOString(); }
function longitude(value: number): number { return ((value + 180) % 360 + 360) % 360 - 180; }
function distance(lat: number, lng: number, otherLat: number, otherLng: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin((otherLat - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(otherLat * rad) * Math.sin((otherLng - lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

async function request(url: URL, provider: string, options: SpaceOptions): Promise<unknown> {
  const cache = options.cache ?? sharedCache;
  const now = options.now ?? Date.now;
  // The common helper bounds fetch and body parsing; this wrapper retains only status/Retry-After.
  const transport: typeof fetch = async (input, init) => {
    const response = await (options.fetch ?? fetch)(input, init);
    if (response.status === 429) {
      const retry = response.headers.get("retry-after");
      const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - now() : 0;
      cache.cooldown(provider, now() + Math.max(provider === "launches" || provider === "n2yo" ? 3_600_000 : 300_000, Number.isFinite(seconds) ? seconds : 0));
    }
    return response;
  };
  return fetchProviderJson(url, { ...options, fetch: transport });
}

function parseSatellites(value: unknown, lat: number, lng: number): SatelliteData {
  const root = record(value), info = record(root.info);
  // N2YO can omit the passes field entirely when it predicts no passes.
  const rows = root.passes === undefined && info.passescount === 0 ? [] : root.passes;
  if (info.satid !== 25544 || !Array.isArray(rows)) throw new Error("Invalid ISS response.");
  const passes = rows.map((value) => {
    const row = record(value);
    const startAt = unix(row.startUTC), peakAt = unix(row.maxUTC), endAt = unix(row.endUTC);
    if (startAt > peakAt || peakAt > endAt) throw new Error("Invalid pass timing.");
    return { startAt, peakAt, endAt, maxElevationDeg: number(row.maxEl, 0, 90),
      startDirection: text(row.startAzCompass), endDirection: text(row.endAzCompass),
      visibleDurationSeconds: number(row.duration, 0, 86_400),
      magnitude: row.mag == null || row.mag === 100000 ? null : number(row.mag, -30, 30) };
  });
  if (info.passescount !== passes.length) throw new Error("Incomplete pass response.");
  return { satelliteId: 25544, satelliteName: text(info.satname), observer: { lat, lng, altitudeM: 0 },
    predictionDays: 2, minimumVisibilitySeconds: 60, passes: passes.sort((a, b) => a.startAt.localeCompare(b.startAt)), attributionUrl: "https://www.n2yo.com/" };
}

type GlobalLaunches = { launches: Omit<SpaceLaunch, "distanceKm">[]; count: number; truncated: boolean };
function parseLaunches(value: unknown): GlobalLaunches {
  const root = record(value);
  if (!Array.isArray(root.results)) throw new Error("Invalid launch list.");
  const count = number(root.count, 0, Number.MAX_SAFE_INTEGER);
  const launches = root.results.map((value) => {
    const row = record(value), pad = record(row.pad), status = record(row.status);
    const location = pad.location == null ? null : record(pad.location);
    const provider = row.launch_service_provider == null ? null : record(row.launch_service_provider);
    // LL2 normal mode coordinates can be numeric strings. Null stays unavailable, never 0.
    const coordinate = (v: unknown, min: number, max: number) => v == null ? null : number(typeof v === "string" && v.trim() ? Number(v) : v, min, max);
    return { id: text(row.id), name: text(row.name), net: optionalDate(row.net),
      windowStart: optionalDate(row.window_start), windowEnd: optionalDate(row.window_end),
      status: text(status.name), provider: provider ? text(provider.name) : null,
      pad: text(pad.name), location: location ? optionalText(location.name) : null,
      lat: coordinate(pad.latitude, -90, 90), lng: coordinate(pad.longitude, -180, 180) };
  });
  return { launches, count, truncated: Boolean(root.next) || count > launches.length };
}

type AuroraGrid = { observationTime: string; forecastTime: string; coordinates: [number, number, number][] };
function parseAurora(value: unknown): AuroraGrid {
  const root = record(value);
  if (!Array.isArray(root.coordinates) || !root.coordinates.length) throw new Error("Empty aurora grid.");
  const coordinates = root.coordinates.map((value): [number, number, number] => {
    if (!Array.isArray(value) || value.length !== 3) throw new Error("Invalid aurora sample.");
    return [longitude(number(value[0], -180, 360)), number(value[1], -90, 90), number(value[2], 0, 100)];
  });
  return { observationTime: date(root["Observation Time"]), forecastTime: date(root["Forecast Time"]), coordinates };
}

export async function fetchSpace(lat: number, lng: number, options: SpaceOptions = {}): Promise<ProviderOutcome<SpaceData>> {
  number(lat, -90, 90); number(lng, -180, 180); lng = longitude(lng);
  const cache = options.cache ?? sharedCache, now = options.now ?? Date.now;
  const disabled = { status: "disabled" } as const;
  const satelliteTask = async (): Promise<ModuleResult<SatelliteData>> => {
    if (options.enabled?.satellites === false) return disabled;
    if (!options.n2yoApiKey?.trim()) return { status: "not_applicable", source: "N2YO", reason: "ISS pass predictions are not configured on this server." };
    const result = await cache.get(`iss:${lat}:${lng}`, "n2yo", 3_600_000, now, async () => {
      const url = new URL(`https://api.n2yo.com/rest/v1/satellite/visualpasses/25544/${lat}/${lng}/0/2/60/`);
      url.searchParams.set("apiKey", options.n2yoApiKey!);
      return parseSatellites(await request(url, "n2yo", options), lat, lng);
    }, "N2YO");
    return result.status === "ok" ? { ...result, data: { ...result.data, passes: result.data.passes.filter((p) => Date.parse(p.endAt) > now()) } } : result;
  };
  const launchTask = async (): Promise<ModuleResult<LaunchData>> => {
    if (options.enabled?.launches === false) return disabled;
    const result = await cache.get("launches:global", "launches", 3_600_000, now,
      async () => parseLaunches(await request(new URL("https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=100&mode=normal"), "launches", options)), "Launch Library 2 / The Space Devs");
    if (result.status !== "ok") return result;
    // Project onto this location AFTER the global-list cache lookup.
    const launches = result.data.launches.filter((l) => l.net === null || Date.parse(l.net) >= now()).map((l): SpaceLaunch => ({ ...l,
      distanceKm: l.lat !== null && l.lng !== null ? distance(lat, lng, l.lat, l.lng) : null,
    })).sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || (a.net ?? "z").localeCompare(b.net ?? "z")).slice(0, 5);
    return { ...result, data: { launches, globalListCount: result.data.count, possiblyTruncated: result.data.truncated, attributionUrl: "https://thespacedevs.com/llapi" } };
  };
  const auroraTask = async (): Promise<ModuleResult<AuroraData>> => {
    if (options.enabled?.aurora === false) return disabled;
    const result = await cache.get("aurora:global", "aurora", 300_000, now,
      async () => parseAurora(await request(new URL("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json"), "aurora", options)), "NOAA SWPC OVATION");
    if (result.status !== "ok") return result;
    let nearest = result.data.coordinates[0]!, nearestDistance = Infinity;
    for (const point of result.data.coordinates) {
      const d = distance(lat, lng, point[1], point[0]);
      if (d < nearestDistance) { nearest = point; nearestDistance = d; }
    }
    return { ...result, data: { observationTime: result.data.observationTime, forecastTime: result.data.forecastTime,
      probabilityPercent: nearest[2], sample: { lat: nearest[1], lng: nearest[0], distanceKm: nearestDistance },
      attributionUrl: "https://www.swpc.noaa.gov/products/aurora-30-minute-forecast" } };
  };
  const [satellites, launches, aurora] = await Promise.all([satelliteTask(), launchTask(), auroraTask()]);
  return { status: "ok", source: "N2YO · Launch Library 2 · NOAA SWPC", data: { satellites, launches, aurora } };
}
