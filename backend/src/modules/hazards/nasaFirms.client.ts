import type { WildfireData, WildfireHotspot } from '@vantage/shared/modules/hazardActivity';
import { checkPoint, fetchHazardText, HazardProviderError, hazardDistanceKm, type HazardClientOptions } from './hazardActivity.service.js';

export interface FirmsClientOptions extends HazardClientOptions { mapKey?: string; source?: string }
type FirmsResult = { status: 'ok'; source: 'NASA FIRMS'; data: WildfireData } | { status: 'not_applicable'; source: 'NASA FIRMS'; reason: string };
type Box = [number, number, number, number];
interface FirmsState {
  cache: Map<string, { expires: number; value: FirmsResult }>;
  flights: Map<string, Promise<FirmsResult>>;
  cooldownUntil: number;
  requests: number[];
}
// Separate credentials and injected transports; never expose keys in cache identifiers or errors.
const transports = new WeakMap<typeof fetch, Map<string, FirmsState>>();
function getState(fetcher: typeof fetch, key: string): FirmsState {
  let keys = transports.get(fetcher);
  if (!keys) { keys = new Map(); transports.set(fetcher, keys); }
  let state = keys.get(key);
  if (!state) { state = { cache: new Map(), flights: new Map(), cooldownUntil: 0, requests: [] }; keys.set(key, state); }
  return state;
}

/** NASA accepts west,south,east,north; split the antimeridian, clamp poles. */
export function firmsBoundingBoxes(lat: number, lng: number, radiusKm: number): Box[] {
  checkPoint(lat, lng, radiusKm, 100);
  const angle = radiusKm / 6371.0088;
  const degrees = angle * 180 / Math.PI;
  const south = Math.max(-90, lat - degrees);
  const north = Math.min(90, lat + degrees);
  if (south === -90 || north === 90) return [[-180, south, 180, north]];
  const longitudeSpan = Math.asin(Math.min(1, Math.sin(angle) / Math.cos(lat * Math.PI / 180))) * 180 / Math.PI;
  const west = lng - longitudeSpan;
  const east = lng + longitudeSpan;
  if (west < -180) return [[west + 360, south, 180, north], [-180, south, east, north]];
  if (east > 180) return [[west, south, 180, north], [-180, south, east - 360, north]];
  return [[west, south, east, north]];
}
function csvFields(line: string): string[] {
  const fields: string[] = [];
  let field = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (c === ',' && !quoted) { fields.push(field.trim()); field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('Invalid FIRMS CSV.');
  fields.push(field.trim());
  return fields;
}
/** VIIRS schema and units: https://firms.modaps.eosdis.nasa.gov/api/area/ */
export function parseFirmsCsv(csv: string): Omit<WildfireHotspot, 'distanceKm'>[] {
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const headers = csvFields(lines.shift() ?? '');
  const required = ['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp', 'satellite', 'instrument'];
  if (new Set(headers).size !== headers.length || required.some((h) => !headers.includes(h))) throw new Error('Invalid FIRMS CSV schema.');
  return lines.filter((line) => line.trim()).map((line) => {
    const values = csvFields(line);
    if (values.length !== headers.length) throw new Error('Invalid FIRMS CSV row.');
    const row = Object.fromEntries(headers.map((h, i) => [h, values[i]]));
    if (!row.latitude || !row.longitude) throw new Error('Invalid FIRMS coordinates.');
    const lat = Number(row.latitude); const lng = Number(row.longitude);
    checkPoint(lat, lng, 1, 100);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.acq_date) || !/^\d{1,4}$/.test(row.acq_time)) throw new Error('Invalid FIRMS acquisition time.');
    const hhmm = row.acq_time.padStart(4, '0');
    if (Number(hhmm.slice(0, 2)) > 23 || Number(hhmm.slice(2)) > 59) throw new Error('Invalid FIRMS acquisition time.');
    const observedAt = `${row.acq_date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00.000Z`;
    if (!Number.isFinite(Date.parse(observedAt)) || new Date(observedAt).toISOString() !== observedAt) throw new Error('Invalid FIRMS acquisition date.');
    const confidence = ({ l: 'low', n: 'nominal', h: 'high' } as const)[row.confidence as 'l' | 'n' | 'h'];
    if (!confidence || row.instrument !== 'VIIRS' || !row.satellite) throw new Error('Invalid FIRMS VIIRS fields.');
    const frp = row.frp === '' ? null : Number(row.frp);
    if (frp !== null && (!Number.isFinite(frp) || frp < 0)) throw new Error('Invalid FIRMS radiative power.');
    return { id: `${row.satellite}:${lat}:${lng}:${observedAt}`, lat, lng, observedAt, confidence, fireRadiativePowerMW: frp, satellite: row.satellite, instrument: row.instrument };
  });
}

export async function fetchWildfires(lat: number, lng: number, options: FirmsClientOptions = {}): Promise<FirmsResult> {
  if (!options.mapKey?.trim()) return { status: 'not_applicable', source: 'NASA FIRMS', reason: 'Satellite fire detections are unavailable: NASA FIRMS map key is not configured.' };
  const source = options.source ?? 'VIIRS_NOAA20_NRT';
  if (!['VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT'].includes(source)) throw new Error('Configure a supported NOAA-20 or NOAA-21 near real-time VIIRS source.');
  const radiusKm = options.radiusKm ?? 50;
  const boxes = firmsBoundingBoxes(lat, lng, radiusKm);
  const now = (options.now ?? Date.now)();
  const endTime = new Date(now).toISOString();
  // NASA day range is UTC calendar days, not a rolling number of hours.
  const startTime = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() - 1)).toISOString();
  const state = getState(options.fetch ?? fetch, options.mapKey);
  const cacheKey = `${source}:${lat}:${lng}:${radiusKm}:${startTime}`;
  const cached = state.cache.get(cacheKey);
  if (cached && cached.expires > now) return cached.value;
  if (state.cooldownUntil > now) throw new Error('NASA FIRMS is cooling down after a provider request limit or failure; retry later.');
  const flight = state.flights.get(cacheKey);
  if (flight) return flight;
  const pending = (async (): Promise<FirmsResult> => {
    try {
      state.requests = state.requests.filter((time) => time > now - 600_000);
      // Conservative local ceiling, shared across all locations using the credential.
      if (state.requests.length + boxes.length > 120) { state.cooldownUntil = now + 60_000; throw new Error('NASA FIRMS local request budget reached; retry later.'); }
      const all: Omit<WildfireHotspot, 'distanceKm'>[] = [];
      for (const box of boxes) {
        state.requests.push(now);
        const bounds = box.map((v) => Number(v.toFixed(6))).join(',');
        const url = new URL(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(options.mapKey!)}/${source}/${bounds}/2`);
        all.push(...parseFirmsCsv(await fetchHazardText(url, options, 'text/csv')));
      }
      const hotspots = [...new Map(all.map((item) => [item.id, item])).values()]
        .map((item) => ({ ...item, distanceKm: Math.round(hazardDistanceKm(lat, lng, item.lat, item.lng) * 10) / 10 }))
        .filter((item) => hazardDistanceKm(lat, lng, item.lat, item.lng) <= radiusKm && item.observedAt >= startTime && item.observedAt <= endTime)
        .sort((a, b) => b.observedAt.localeCompare(a.observedAt) || a.distanceKm - b.distanceKm);
      const value: FirmsResult = { status: 'ok', source: 'NASA FIRMS', data: {
        kind: 'wildfires', query: { lat, lng, radiusKm, startTime, endTime, source, dayRange: 2 },
        hotspots: hotspots.slice(0, 100), returnedCount: hotspots.length, truncated: hotspots.length > 100,
        latestObservationAt: hotspots[0]?.observedAt ?? null,
        coverage: 'Global VIIRS satellite thermal detections over the previous and current UTC calendar day. Hot spots can include vegetation fires, volcanoes, and other heat sources; these are not confirmed wildfires. Clouds, satellite overpass timing, and processing delays can hide fires.',
        attribution: { text: 'NASA FIRMS / LANCE · VIIRS', url: 'https://firms.modaps.eosdis.nasa.gov/' },
      } };
      if (state.cache.size >= 256) state.cache.delete(state.cache.keys().next().value!);
      state.cache.set(cacheKey, { expires: now + 900_000, value });
      return value;
    } catch (error) {
      state.cooldownUntil = Math.max(state.cooldownUntil, now + (error instanceof HazardProviderError ? error.retryAfterMs : 60_000));
      throw new Error(error instanceof HazardProviderError ? error.message : 'NASA FIRMS data could not be validated; retry later.');
    }
  })();
  state.flights.set(cacheKey, pending);
  try { return await pending; } finally { state.flights.delete(cacheKey); }
}
