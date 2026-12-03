/** Shared bounded text transport; provider URLs and response bodies never enter errors. */
export interface HazardClientOptions {
  fetch?: typeof fetch;
  now?: () => number;
  signal?: AbortSignal;
  timeoutMs?: number;
  radiusKm?: number;
}
export class HazardProviderError extends Error {
  constructor(message: string, public readonly retryAfterMs = 60_000) { super(message); }
}
export function retryAfterMs(value: string | null, now: number): number {
  const delay = value == null ? NaN : /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(60_000, Math.min(3_600_000, delay)) : 60_000;
}
export async function fetchHazardText(url: URL, options: HazardClientOptions, accept: string, maxBytes = 2_000_000): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new Error('Invalid provider timeout.');
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  try {
    const response = await (options.fetch ?? fetch)(url, { signal, headers: { Accept: accept } });
    if (!response.ok) {
      await response.body?.cancel();
      throw new HazardProviderError(response.status === 429 ? 'Provider request limit reached; retry later.' : 'Hazard provider is unavailable.', retryAfterMs(response.headers.get('retry-after'), (options.now ?? Date.now)()));
    }
    if (Number(response.headers.get('content-length')) > maxBytes) { await response.body?.cancel(); throw new Error('Oversized feed'); }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Missing feed');
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) { await reader.cancel(); throw new Error('Oversized feed'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    signal.throwIfAborted();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const prefix = new TextDecoder().decode(bytes.subarray(0, 120));
    return new TextDecoder(/encoding=["']ISO-8859-1["']/i.test(prefix) ? 'iso-8859-1' : 'utf-8').decode(bytes);
  } catch (error) {
    if (error instanceof HazardProviderError) throw error;
    throw new HazardProviderError(signal.aborted ? 'Hazard provider request timed out or was cancelled.' : 'Hazard provider data could not be loaded.');
  }
}
export function checkPoint(lat: number, lng: number, radiusKm: number, maxRadius: number): void {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 || !Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > maxRadius) throw new Error('Invalid hazard query.');
}
export function hazardDistanceKm(lat: number, lng: number, otherLat: number, otherLng: number): number {
  const rad = (v: number) => v * Math.PI / 180;
  const a = Math.sin(rad(otherLat - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(otherLat)) * Math.sin(rad(otherLng - lng) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}
