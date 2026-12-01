import type { ModuleResult } from "@vantage/shared";

type Cached = { expires: number; result: ModuleResult<unknown> };

/** Process-local shared upstream caches. Global lists are cached before location selection. */
export class SpaceCache {
  private entries = new Map<string, Cached>();
  private flights = new Map<string, Promise<ModuleResult<unknown>>>();
  private cooldowns = new Map<string, number>();
  private n2yoRequests: number[] = [];

  cooldown(provider: string, until: number): void {
    this.cooldowns.set(provider, Math.max(until, this.cooldowns.get(provider) ?? 0));
  }

  async get<T>(key: string, provider: string, ttlMs: number, now: () => number,
    load: () => Promise<T>, source: string): Promise<ModuleResult<T>> {
    const time = now();
    const cached = this.entries.get(key);
    if (cached && cached.expires > time) return cached.result as ModuleResult<T>;
    if (this.flights.has(key)) return this.flights.get(key)! as Promise<ModuleResult<T>>;
    if ((this.cooldowns.get(provider) ?? 0) > time) {
      return { status: "error", message: `${source} is temporarily rate limited. Please try again later.` };
    }
    // N2YO visualpasses has a 100/hour quota. Reserve headroom for other consumers of the key.
    if (provider === "n2yo") {
      this.n2yoRequests = this.n2yoRequests.filter((at) => at > time - 3_600_000);
      if (this.n2yoRequests.length >= 80) return { status: "error", message: "N2YO request budget reached. Please try again later." };
      this.n2yoRequests.push(time);
    }
    const flight = (async (): Promise<ModuleResult<T>> => {
      try {
        const data = await load();
        const fetchedAt = now();
        const result: ModuleResult<T> = { status: "ok", source, fetchedAt: new Date(fetchedAt).toISOString(), data };
        this.entries.set(key, { expires: fetchedAt + ttlMs, result });
        // Bound memory even when the globe is explored across many distinct cells.
        if (this.entries.size > 1000) this.entries.delete(this.entries.keys().next().value!);
        return result;
      } catch {
        // Brief failure caching protects exhausted/unavailable upstreams across locations.
        this.cooldown(provider, now() + 30_000);
        return { status: "error", message: `${source} data could not be loaded. Please try again later.` };
      } finally {
        this.flights.delete(key);
      }
    })();
    this.flights.set(key, flight);
    return flight;
  }
}

export function createSpaceCache(): SpaceCache { return new SpaceCache(); }
