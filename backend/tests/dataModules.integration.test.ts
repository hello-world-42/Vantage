import type { SpaceData } from "@vantage/shared/modules/space";
import type { SkyConditionsData } from "@vantage/shared/modules/skyConditions";
import assert from "node:assert/strict";
import test from "node:test";
import { createAggregator } from "../src/aggregator/aggregateLocation.js";
import { createModuleRegistry } from "../src/aggregator/moduleRegistry.js";
import { createMemoryCache } from "../src/cache/memoryCache.js";
import { fetchAirQuality } from "../src/modules/airQuality/airQuality.service.js";
import { fetchOcean } from "../src/modules/ocean/ocean.service.js";
import { calculateAstronomy } from "../src/modules/astronomy/suncalc.service.js";
import { reverseGeocodeLocation } from "../src/modules/geo/mapboxReverseGeocoding.client.js";
import { createLocationResolver } from "../src/modules/geo/geo.service.js";
import { createProviderEnabledResolver } from "../src/db/providerSettings.js";
import { weatherFixture } from "./fixtures/weather.js";
import { earthquakeCollection } from "./fixtures/earthquakes.js";

// Controlled fixtures are deliberately synthetic. Live source verification is recorded separately.
const airFixture = () => ({
  current_units: { time: "unixtime", us_aqi: "USAQI", pm2_5: "μg/m³", pm10: "μg/m³", ozone: "μg/m³", nitrogen_dioxide: "μg/m³" },
  current: { time: 1795953600, us_aqi: 0, pm2_5: null, pm10: 12.4, ozone: 30, nitrogen_dioxide: 4 },
});
const oceanFixture = () => ({
  current_units: { time: "unixtime", wave_height: "m", wave_direction: "°", wave_period: "s" },
  current: { time: 1795953600, wave_height: 0, wave_direction: null, wave_period: 8.2 },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const auroraFixture = () => ({
  "Observation Time": "2026-11-29T18:00:00Z",
  "Forecast Time": "2026-11-29T18:30:00Z",
  coordinates: [[286, 41, 0], [0, 70, 25]],
});

const geoFixture = () => ({ type: "FeatureCollection", features: [{ type: "Feature", properties: {
  feature_type: "place", name: "Fixture City", context: {
    place: { name: "Fixture City" }, region: { name: "Fixture Region" }, country: { name: "Fixture Country", country_code: "us" },
  },
} }] });
const transport = (body: unknown): typeof fetch => async () => json(body);

test("air quality requests the correct keyless source and preserves zero, null, units and model timestamp", async () => {
  const result = await fetchAirQuality(12, 34, { fetch: async (input) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://air-quality-api.open-meteo.com");
    assert.equal(url.searchParams.get("latitude"), "12");
    assert.equal(url.searchParams.get("longitude"), "34");
    assert.equal(url.searchParams.get("timeformat"), "unixtime");
    assert.equal(url.searchParams.has("apikey"), false);
    return json(airFixture());
  } });
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.data.usAqi, 0);
  assert.equal(result.data.pm2_5, null);
  assert.equal(result.data.pm10, 12.4);
  assert.equal(result.data.units.pollutants, "μg/m³");
  assert.equal(result.data.validAt, new Date(airFixture().current.time * 1000).toISOString());
});

test("air quality reports all-null data as unavailable, never clean air", async () => {
  const fixture = airFixture();
  Object.assign(fixture.current, { us_aqi: null, pm2_5: null, pm10: null, ozone: null, nitrogen_dioxide: null });
  const result = await fetchAirQuality(0, 0, { fetch: transport(fixture) });
  assert.equal(result.status, "not_applicable");
});

test("marine data preserves zero waves and uses nearest selection rather than moving an inland point to sea", async () => {
  const result = await fetchOcean(0, -140, { fetch: async (input) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://marine-api.open-meteo.com");
    assert.equal(url.searchParams.get("cell_selection"), "nearest");
    return json(oceanFixture());
  } });
  assert.equal(result.status, "ok");
  if (result.status !== "ok") return;
  assert.equal(result.data.waveHeight, 0);
  assert.equal(result.data.waveDirection, null);
  assert.equal(result.data.wavePeriod, 8.2);
  assert.deepEqual(result.data.units, { waveHeight: "m", waveDirection: "°", wavePeriod: "s" });
});

test("inland/all-null marine results are not applicable rather than invented ocean conditions", async () => {
  const fixture = oceanFixture();
  Object.assign(fixture.current, { wave_height: null, wave_direction: null, wave_period: null });
  assert.equal((await fetchOcean(33.875, -84.375, { fetch: transport(fixture) })).status, "not_applicable");
});

test("new modeled providers reject invalid coordinates before any upstream request", async () => {
  for (const provider of [fetchAirQuality, fetchOcean]) {
    for (const [lat, lng] of [[NaN, 0], [91, 0], [0, 181], [0, Infinity]]) {
      await assert.rejects(provider(lat, lng, { fetch: async () => assert.fail("Must not fetch") }));
    }
  }
});

test("new modeled providers reject wrong units and malformed data instead of displaying them as real", async () => {
  const air = airFixture(); air.current_units.pm10 = "mg/m³";
  await assert.rejects(fetchAirQuality(0, 0, { fetch: transport(air) }));
  const ocean = oceanFixture(); ocean.current.wave_height = -5;
  await assert.rejects(fetchOcean(0, 0, { fetch: transport(ocean) }));
  await assert.rejects(fetchOcean(0, 0, { fetch: transport({}) }));
  await assert.rejects(fetchAirQuality(0, 0, { fetch: async () => new Response("invalid-json") }));
});

test("new provider HTTP failures are sanitized and support caller abort and body timeout", async () => {
  await assert.rejects(fetchAirQuality(0, 0, { fetch: async () => json({ private: "do-not-expose" }, 429) }), (error: Error) => !error.message.includes("do-not-expose"));
  const controller = new AbortController(); controller.abort();
  await assert.rejects(fetchOcean(0, 0, { signal: controller.signal }));
  const slow: typeof fetch = async (_url, init) => new Response(new ReadableStream({ start(controller) {
    init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")), { once: true });
  } }));
  // AbortSignal.timeout is unref'ed; keep the test alive while the stalled body is exercised.
  const keepAlive = setTimeout(() => {}, 1000);
  try { await assert.rejects(fetchAirQuality(0, 0, { fetch: slow, timeoutMs: 10 })); }
  finally { clearTimeout(keepAlive); }
});

test("astronomy computes equinox sunlight and bounded moon values with explicit UTC dates", () => {
  const result = calculateAstronomy(0, 0, new Date("2026-03-20T12:00:00Z"));
  assert.equal(result.dateUtc, "2026-03-20");
  assert.ok(result.sunrise && result.sunset);
  const sunrise = Date.parse(result.sunrise);
  const sunset = Date.parse(result.sunset);
  assert.ok(sunrise > Date.parse("2026-03-20T05:45:00Z") && sunrise < Date.parse("2026-03-20T06:30:00Z"));
  assert.ok((sunset - sunrise) / 3600000 > 11.8 && (sunset - sunrise) / 3600000 < 12.3);
  assert.ok(result.moonIlluminatedFraction !== null && result.moonIlluminatedFraction >= 0 && result.moonIlluminatedFraction <= 1);
  assert.ok(result.moonPhase !== null && result.moonPhase >= 0 && result.moonPhase <= 1);
});

test("astronomy safely returns null polar events and serializes exact poles and date-line locations", () => {
  for (const [lat, lng] of [[90, 0], [-90, 0], [89.875, 180], [-89.875, -180]]) {
    const result = calculateAstronomy(lat, lng, new Date("2026-06-21T12:00:00Z"));
    assert.equal(result.sunrise, null);
    assert.equal(result.sunset, null);
    assert.doesNotThrow(() => JSON.stringify(result));
    assert.ok(!JSON.stringify(result).includes("Invalid Date"));
  }
});

test("astronomy rejects invalid inputs instead of calculating fabricated values", () => {
  assert.throws(() => calculateAstronomy(NaN, 0));
  assert.throws(() => calculateAstronomy(0, 181));
  assert.throws(() => calculateAstronomy(0, 0, new Date("invalid")));
});

test("reverse location lookup requests administrative layers without Mapbox's incompatible multi-type limit", async () => {
  const info = await reverseGeocodeLocation(33.75, -84.39, "dummy-token", { fetch: async (input) => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get("types"), "place,region,country");
    assert.equal(url.searchParams.has("limit"), false);
    assert.equal(url.searchParams.get("latitude"), "33.75");
    assert.equal(url.searchParams.get("longitude"), "-84.39");
    return json(geoFixture());
  } });
  assert.deepEqual(info, { name: "Fixture City", city: "Fixture City", region: "Fixture Region", country: "Fixture Country", countryCode: "US" });
});

test("reverse location lookup accepts country-only context and never invents an ocean city", async () => {
  const country = { type: "FeatureCollection", features: [{ type: "Feature", properties: { feature_type: "country", name: "Fixture Country", context: { country: { country_code: "CA" } } } }] };
  const info = await reverseGeocodeLocation(50, -100, "dummy-token", { fetch: transport(country) });
  assert.equal(info?.city, null); assert.equal(info?.countryCode, "CA");
  assert.equal(await reverseGeocodeLocation(0, -140, "dummy-token", { fetch: transport({ type: "FeatureCollection", features: [] }) }), null);
  await assert.rejects(reverseGeocodeLocation(0, 0, "dummy-token", { fetch: transport({ type: "FeatureCollection", features: [{ type: "Feature", properties: { feature_type: "place", context: { country: { country_code: "USA" } } } }] }) }));
});

test("location resolver shares concurrent exact-point lookups without persisting temporary Mapbox data", async () => {
  let calls = 0;
  const resolver = createLocationResolver("dummy-token", { fetch: async () => { calls++; return json(geoFixture()); } });
  await Promise.all([resolver(12, 34), resolver(12, 34), resolver(12, 34)]);
  assert.equal(calls, 1);
  await resolver(12, 34); assert.equal(calls, 2);
});

test("aggregator separates exact-point city names from cached environmental grid data", async () => {
  let namedPoint: number[] = [];
  let environmentalCalls = 0;
  const aggregate = createAggregator({ cache: createMemoryCache(),
    resolveLocation: async (lat, lng) => { namedPoint = [lat, lng]; return { name: "Fixture City", city: "Fixture City", region: null, country: "Fixture Country", countryCode: "US" }; },
    modules: [{ id: "weather", label: "Weather", scope: "cell", ttlSeconds: 600,
      fetch: async ({ cell }) => { environmentalCalls++; return { status: "ok", source: "fixture", data: { lat: cell.lat, lng: cell.lng } }; } }],
  });
  const a = await aggregate({ lat: 33.75, lng: -84.39 });
  assert.equal(namedPoint[0], 33.75); assert.ok(Math.abs(namedPoint[1] + 84.39) < 1e-10);
  assert.equal(a.location?.status, "ok");
  if (a.modules.weather?.status === "ok") assert.deepEqual(a.modules.weather.data, { lat: a.cell.lat, lng: a.cell.lng });
  await aggregate({ lat: 33.76, lng: -84.38 });
  assert.equal(environmentalCalls, 1);
});

test("metadata lookup failure cannot suppress environmental data or leak upstream details", async () => {
  const aggregate = createAggregator({ cache: createMemoryCache(), logError: () => {},
    resolveLocation: async () => { throw new Error("private-provider-detail"); },
    modules: [{ id: "astronomy", label: "Astronomy", scope: "cell", ttlSeconds: 600,
      fetch: async () => ({ status: "ok", source: "fixture", data: {} }) }],
  });
  const response = await aggregate({ lat: 0, lng: 0 });
  assert.equal(response.location?.status, "error"); assert.equal(response.modules.astronomy?.status, "ok");
  assert.equal(JSON.stringify(response).includes("private-provider-detail"), false);
});

test("registry composes the location dashboard, isolates NWS failure and caches available results", async (t) => {
  const calls = new Map<string, number>();
  t.mock.method(globalThis, "fetch", async (input: URL | string) => {
    const url = new URL(String(input));
    calls.set(url.hostname, (calls.get(url.hostname) ?? 0) + 1);
    if (url.hostname === "api.open-meteo.com") return json(weatherFixture());
    if (url.hostname === "air-quality-api.open-meteo.com") return json(airFixture());
    if (url.hostname === "marine-api.open-meteo.com") return json(oceanFixture());
    if (url.hostname === "earthquake.usgs.gov") return json(earthquakeCollection());
    if (url.hostname === "api.weather.gov") return json({}, 503);
    if (url.hostname === "services.swpc.noaa.gov") return json(auroraFixture());
    if (url.hostname === "ll.thespacedevs.com") return json({ count: 0, next: null, results: [] });
    if (url.hostname === "firms.modaps.eosdis.nasa.gov") {
      return new Response("latitude,longitude,acq_date,acq_time,confidence,frp,satellite,instrument");
    }
    if (url.hostname === "volcano.si.edu") {
      return new Response("<rss><channel><pubDate>Thu, 19 Nov 2026 03:26:11 -0500</pubDate></channel></rss>");
    }
    assert.fail(`Unexpected provider ${url.hostname}`);
  });
  const aggregate = createAggregator({ cache: createMemoryCache(), logError: () => {}, modules: createModuleRegistry({ nwsUserAgent: "Vantage fixture tests", firmsMapKey: "fixture-key" }) });
  const response = await aggregate({ lat: 33.75, lng: -84.39, country: "US" });
  for (const id of ["weather", "airQuality", "earthquakes", "astronomy", "ocean", "skyConditions", "space", "wildfires", "volcanoes"] as const) assert.equal(response.modules[id]?.status, "ok", id);
  assert.equal(response.modules.hazards?.status, "error");
  await aggregate({ lat: 33.76, lng: -84.38, country: "US" });
  assert.equal(calls.get("api.open-meteo.com"), 1);
  assert.equal(calls.get("earthquake.usgs.gov"), 1);
  assert.equal(calls.get("api.weather.gov"), 2); // Failed sources are retried only on an explicit new request.
});

test("NWS makes no request outside US or without configuration", async () => {
  const module = createModuleRegistry({}).find((value) => value.id === "hazards")!;
  const cell = { key: "fixture", lat: 50, lng: 0, sizeDeg: 0.25 };
  for (const countryCode of [null, "GB", "US"]) {
    const result = await module.fetch({ query: { lat: 50, lng: 0 }, cell, countryCode, signal: new AbortController().signal });
    assert.equal(result.status, "not_applicable");
  }
});

test("astronomy's daily cache expires logically at a UTC date boundary", async () => {
  let now = new Date("2026-11-29T23:59:00Z"); let calls = 0;
  const aggregate = createAggregator({ cache: createMemoryCache(), now: () => now, modules: [{
    id: "astronomy", label: "Astronomy", scope: "cell", ttlSeconds: 21600,
    fetch: async () => { calls++; return { status: "ok", source: "fixture", data: {} }; },
  }] });
  await aggregate({ lat: 0, lng: 0 }); await aggregate({ lat: 0, lng: 0 }); assert.equal(calls, 1);
  now = new Date("2026-11-30T00:01:00Z"); await aggregate({ lat: 0, lng: 0 }); assert.equal(calls, 2);
});

test("an administrator disabling a source suppresses even cached data without calling the provider", async () => {
  let enabled = true, time = 0, calls = 0;
  const aggregate = createAggregator({ cache: createMemoryCache(),
    isEnabled: createProviderEnabledResolver({ isDatabaseConfigured: () => true, now: () => time, readSource: async () => enabled }),
    modules: [{ id: "weather", label: "Weather", scope: "cell", ttlSeconds: 600,
      fetch: async () => { calls++; return { status: "ok", source: "fixture", data: { temperature: 10 } }; } }],
  });
  assert.equal((await aggregate({ lat: 0, lng: 0 })).modules.weather?.status, "ok");
  enabled = false; time = 5_000;
  assert.equal((await aggregate({ lat: 0, lng: 0 })).modules.weather?.status, "disabled");
  assert.equal(calls, 1);
  enabled = true; time = 10_000;
  assert.equal((await aggregate({ lat: 0, lng: 0 })).modules.weather?.status, "ok");
  assert.equal(calls, 1);
});

test("Sky Conditions rechecks independent source switches on an already queried cell", async () => {
  let viirs = true;
  const modules = createModuleRegistry({
    isSourceEnabled: async (source) => source === "VIIRS" ? viirs : true,
  }).filter(({ id }) => id === "skyConditions");
  const aggregate = createAggregator({ modules, cache: createMemoryCache() });
  const point = { lat: 40.75, lng: -73.98 };
  const read = async () => (await aggregate(point)).modules.skyConditions;
  const initial = await read();
  assert.equal(initial?.status, "ok");
  if (initial?.status !== "ok") return;
  assert.equal((initial.data as SkyConditionsData).lightPollution.status, "ok");
  viirs = false;
  const disabled = await read();
  assert.equal(disabled?.status, "ok");
  if (disabled?.status !== "ok") return;
  assert.equal((disabled.data as SkyConditionsData).lightPollution.status, "disabled");
  assert.equal((disabled.data as SkyConditionsData).population.status, "ok");
});

test("Space isolates a throttled feed, honors source switches and distinguishes empty ISS predictions", async (t) => {
  const calls = new Map<string, number>();
  const start = Math.floor(Date.now() / 1000) + 3600;
  t.mock.method(globalThis, "fetch", async (input: URL | string) => {
    const url = new URL(String(input));
    calls.set(url.hostname, (calls.get(url.hostname) ?? 0) + 1);
    if (url.hostname === "services.swpc.noaa.gov") return json(auroraFixture());
    if (url.hostname === "ll.thespacedevs.com") {
      return new Response(null, { status: 429, headers: { "Retry-After": "30" } });
    }
    assert.equal(url.hostname, "api.n2yo.com");
    assert.equal(url.searchParams.get("apiKey"), "fixture-key");
    assert.match(url.pathname, /visualpasses\/25544\//);
    if (Number(url.pathname.split("/")[6]) > 60) {
      return json({ info: { satid: 25544, satname: "SPACE STATION", passescount: 0 } });
    }
    return json({
      info: { satid: 25544, satname: "SPACE STATION", passescount: 1 },
      passes: [{ startUTC: start, maxUTC: start + 60, endUTC: start + 120, maxEl: 40,
        startAzCompass: "NW", endAzCompass: "SE", duration: 90, mag: -2 }],
    });
  });

  let n2yoEnabled = true;
  const modules = createModuleRegistry({
    n2yoApiKey: "fixture-key",
    isSourceEnabled: async (source) => source !== "N2YO" || n2yoEnabled,
  }).filter(({ id }) => id === "space");
  const aggregate = createAggregator({ modules, cache: createMemoryCache() });
  const read = async (lat: number, lng: number) => {
    const result = (await aggregate({ lat, lng })).modules.space;
    assert.ok(result?.status === "ok");
    return result.data as SpaceData;
  };

  const first = await read(40.75, -73.98);
  assert.ok(first.satellites.status === "ok");
  assert.equal(first.satellites.data.passes[0].maxElevationDeg, 40);
  assert.equal(first.launches.status, "error");
  assert.ok(first.aurora.status === "ok");
  assert.equal(first.aurora.data.probabilityPercent, 0);

  n2yoEnabled = false;
  assert.equal((await read(40.75, -73.98)).satellites.status, "disabled");
  const second = await read(70, 0);
  assert.equal(second.satellites.status, "disabled");
  assert.equal(second.launches.status, "error");
  assert.ok(second.aurora.status === "ok");
  assert.equal(second.aurora.data.probabilityPercent, 25);
  assert.equal(calls.get("api.n2yo.com"), 1);

  n2yoEnabled = true;
  const noPasses = (await read(70, 0)).satellites;
  assert.ok(noPasses.status === "ok");
  assert.deepEqual(noPasses.data.passes, []);
  assert.equal(calls.get("api.n2yo.com"), 2);
  assert.equal(calls.get("ll.thespacedevs.com"), 1);
  assert.equal(calls.get("services.swpc.noaa.gov"), 1);
});
