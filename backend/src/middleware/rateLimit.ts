import type { RequestHandler } from "express";

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  maxKeys?: number;
  now?: () => number;
}

/** Fixed windows per IP. New clients fail closed at capacity so rotating IPs cannot evict quotas. */
export function createRateLimit(options: RateLimitOptions): RequestHandler {
  const { windowMs, maxRequests, maxKeys = 10_000, now = Date.now } = options;
  for (const value of [windowMs, maxRequests, maxKeys]) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Rate limits must be positive safe integers");
  }
  const clients = new Map<string, { count: number; expiresAt: number }>();
  return (req, res, next) => {
    const time = now();
    const key = req.ip ?? req.socket?.remoteAddress ?? "unknown";
    let client = clients.get(key);
    if (client && client.expiresAt <= time) { clients.delete(key); client = undefined; }
    if (!client && clients.size >= maxKeys) {
      for (const [storedKey, value] of clients) {
        if (value.expiresAt <= time) clients.delete(storedKey);
      }
    }
    const reject = (expiresAt: number) => {
      res.set("Retry-After", String(Math.max(1, Math.ceil((expiresAt - time) / 1_000))));
      res.set("Cache-Control", "no-store");
      res.status(429).json({ error: "Too many requests; try again later" });
    };
    if (!client) {
      if (clients.size >= maxKeys) {
        let earliest = Infinity;
        for (const value of clients.values()) earliest = Math.min(earliest, value.expiresAt);
        reject(earliest);
        return;
      }
      client = { count: 0, expiresAt: time + windowMs };
      clients.set(key, client);
    }
    if (client.count >= maxRequests) { reject(client.expiresAt); return; }
    client.count++;
    next();
  };
}
