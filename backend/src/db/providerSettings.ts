import type { ModuleId } from "@vantage/shared";
import { query } from "./client.js";

const MODULE_SOURCES: Partial<Record<ModuleId, string>> = {
  weather: "Open-Meteo", airQuality: "Open-Meteo", ocean: "Open-Meteo",
  earthquakes: "USGS", hazards: "NWS",
  wildfires: "NASA FIRMS", volcanoes: "Smithsonian GVP",
};

interface ProviderEnabledOptions {
  readSource?: (name: string) => Promise<boolean | null>;
  isDatabaseConfigured?: () => boolean;
  timeoutMs?: number;
  cacheTtlMs?: number;
  now?: () => number;
}

async function readSource(name: string): Promise<boolean | null> {
  const result = await query<{ is_enabled: boolean }>(
    "SELECT is_enabled FROM data_sources WHERE name = $1 LIMIT 1", [name],
  );
  return result.rows[0]?.is_enabled ?? null;
}

/** Missing DB configuration allows public data. Configured settings failures never bypass admin switches. */
export function createProviderEnabledResolver(options: ProviderEnabledOptions = {}) {
  const read = options.readSource ?? readSource;
  const configured = options.isDatabaseConfigured ?? (() => Boolean(process.env.DATABASE_URL?.trim()));
  const timeoutMs = options.timeoutMs ?? 2_000;
  const cacheTtlMs = options.cacheTtlMs ?? 5_000;
  const now = options.now ?? Date.now;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error("Provider timeout must be a positive safe integer");
  if (!Number.isSafeInteger(cacheTtlMs) || cacheTtlMs < 0) throw new Error("Provider cache TTL must be a nonnegative safe integer");
  const inFlight = new Map<string, Promise<boolean>>();
  const cache = new Map<string, { enabled: boolean; expiresAt: number }>();
  const sourceEnabled = async (source: string): Promise<boolean> => {
    if (!configured()) return true;
    const cached = cache.get(source);
    if (cached && cached.expiresAt > now()) return cached.enabled;
    const existing = inFlight.get(source);
    if (existing) return existing;
    const startedAt = now();
    let timedOut = false;
    const pending = Promise.resolve().then(() => read(source)).then((enabled) => {
      const value = enabled === true;
      if (!timedOut) cache.set(source, { enabled: value, expiresAt: startedAt + cacheTtlMs });
      return value;
    });
    let timer: ReturnType<typeof setTimeout>;
    const bounded = Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error("Provider settings lookup timed out"));
        }, timeoutMs);
      }),
    ]).finally(() => clearTimeout(timer));
    inFlight.set(source, bounded);
    // Retain timed-out reads until the underlying query settles, bounding pending DB work to one per source.
    const settled = () => { if (inFlight.get(source) === bounded) inFlight.delete(source); };
    void pending.then(settled, settled);
    return bounded;
  };
  return Object.assign((id: ModuleId): Promise<boolean> => {
    const source = MODULE_SOURCES[id];
    return source ? sourceEnabled(source) : Promise.resolve(true);
  }, { source: sourceEnabled });
}
