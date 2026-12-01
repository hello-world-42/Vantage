import { join } from "node:path";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env.js";
import { createMemoryCache } from "./cache/memoryCache.js";
import { createModuleRegistry } from "./aggregator/moduleRegistry.js";
import { createAggregator, type AggregateLocation } from "./aggregator/aggregateLocation.js";
import { createLocationRouter } from "./routes/location.js";
import { authRouter } from "./routes/auth.js";
import { favoritesRouter } from "./routes/favorites.js";
import { createGeocodeRouter } from "./routes/geocode.js";
import { createRandomRouter } from "./routes/random.js";
import { createLocationResolver } from "./modules/geo/geo.service.js";
import { profileRouter } from "./routes/profile.js";
import { adminRouter } from "./routes/admin.js";
import { createRateLimit } from "./middleware/rateLimit.js";
import { createProviderEnabledResolver } from "./db/providerSettings.js";

export interface AppOptions {
  /** Inject a fake aggregator in tests; production builds the real one from env. */
  aggregateLocation?: AggregateLocation;
  /** Absolute path to a built frontend for same-origin production serving. */
  frontendDirectory?: string;
}

/**
 * Builds the Express app without starting a server.
 * server.ts calls listen(); tests can import this directly.
 */
export function createApp(options: AppOptions = {}) {
  const app = express();

  app.use(helmet(options.frontendDirectory ? {
    contentSecurityPolicy: {
      directives: {
        connectSrc: ["'self'", "https://api.mapbox.com", "https://events.mapbox.com", "https://*.tiles.mapbox.com"],
        imgSrc: ["'self'", "data:", "blob:"],
        workerSrc: ["'self'", "blob:"],
      },
    },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  } : undefined));
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "vantage-backend", time: new Date().toISOString() });
  });

  // Separate quotas keep CSRF/session bootstrap available while bounding expensive public work.
  const dataLimit = createRateLimit({ windowMs: 60_000, maxRequests: 120 });
  app.use(["/api/location", "/api/geocode", "/api/random"], dataLimit);
  app.post("/api/auth/login", createRateLimit({ windowMs: 60_000, maxRequests: 10 }));
  app.post("/api/auth/register", createRateLimit({ windowMs: 60_000, maxRequests: 10 }));
  app.put("/api/profile", createRateLimit({ windowMs: 60_000, maxRequests: 10 }));

  const providerEnabled = createProviderEnabledResolver();
  const aggregateLocation =
    options.aggregateLocation ??
    createAggregator({
      modules: createModuleRegistry({
        nwsUserAgent: env.NWS_USER_AGENT,
        n2yoApiKey: env.N2YO_API_KEY,
        firmsMapKey: env.NASA_FIRMS_MAP_KEY,
        firmsSource: env.FIRMS_SOURCE,
        isSourceEnabled: providerEnabled.source,
      }),
      cache: createMemoryCache(), // CACHE_DRIVER=redis gets wired in when redisCache.ts exists
      isEnabled: providerEnabled,
      resolveLocation: env.MAPBOX_TOKEN
        ? createLocationResolver(env.MAPBOX_TOKEN)
        : async () => null,
    });

  app.use("/api", createLocationRouter(aggregateLocation));
  app.use("/api/auth", authRouter);
  app.use("/api/favorites", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }, favoritesRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/geocode", createGeocodeRouter({ getAccessToken: () => env.MAPBOX_TOKEN }));
  app.use("/api/random", createRandomRouter());

  // Keep API misses as JSON even when browser routes are served by this process.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  if (options.frontendDirectory) {
    const index = join(options.frontendDirectory, "index.html");
    app.use(express.static(options.frontendDirectory, { index: false, redirect: false }));
    app.get(["/", "/globe", "/auth/callback"], (_req, res, next) => {
      res.set("Cache-Control", "no-cache");
      res.sendFile(index, (error) => {
        if (error) next(error);
      });
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    res.set("Cache-Control", "no-store");
    if (error?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON body" });
    } else if (error?.type === "entity.too.large") {
      res.status(413).json({ error: "Request body too large" });
    } else if (error?.type === "charset.unsupported" || error?.type === "encoding.unsupported") {
      res.status(415).json({ error: "Unsupported request encoding" });
    } else {
      res.status(500).json({ error: "Internal server error" });
    }
  };
  app.use(handleError);

  return app;
}
