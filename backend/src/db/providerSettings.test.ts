import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModuleId } from "@vantage/shared";
import * as providerSettingsModule from "./providerSettings.js";

const createProviderEnabledResolver = (providerSettingsModule as unknown as {
  createProviderEnabledResolver: (options?: {
    readSource?: (name: string) => Promise<boolean | null>;
    isDatabaseConfigured?: () => boolean;
    timeoutMs?: number;
    cacheTtlMs?: number;
    now?: () => number;
  }) => (id: ModuleId) => Promise<boolean>;
}).createProviderEnabledResolver;

test("provider switches control all modules backed by the same source", async () => {
  const requested: string[] = [];
  const enabled = createProviderEnabledResolver({
    isDatabaseConfigured: () => true,
    cacheTtlMs: 0,
    readSource: async (name) => {
      requested.push(name);
      return name !== "Open-Meteo";
    },
  });
  for (const id of ["weather", "airQuality", "ocean"] as const) {
    assert.equal(await enabled(id), false);
  }
  assert.equal(await enabled("earthquakes"), true);
  assert.equal(await enabled("hazards"), true);
  assert.equal(await enabled("astronomy"), true);
  assert.deepEqual(requested, ["Open-Meteo", "Open-Meteo", "Open-Meteo", "USGS", "NWS"]);
});

test("public data works without a database; configured missing rows and failures fail closed", async () => {
  const noDb = createProviderEnabledResolver({
    isDatabaseConfigured: () => false,
    readSource: async () => { throw new Error("Must not query without config"); },
  });
  assert.equal(await noDb("weather"), true);
  const missing = createProviderEnabledResolver({
    isDatabaseConfigured: () => true, readSource: async () => null,
  });
  assert.equal(await missing("weather"), false);
  const broken = createProviderEnabledResolver({
    isDatabaseConfigured: () => true,
    readSource: async () => { throw new Error("Database unavailable"); },
  });
  await assert.rejects(broken("weather"), /Database unavailable/);
  assert.equal(await broken("astronomy"), true);
});

test("concurrent module checks share a lookup and a hung database cannot hold the dashboard open", async () => {
  let calls = 0;
  const enabled = createProviderEnabledResolver({
    isDatabaseConfigured: () => true, timeoutMs: 15,
    readSource: async () => { calls++; return new Promise(() => {}); },
  });
  const outcomes = await Promise.allSettled([enabled("weather"), enabled("airQuality"), enabled("ocean")]);
  assert.ok(outcomes.every((outcome) => outcome.status === "rejected"));
  await assert.rejects(enabled("weather"), /timed out/i);
  assert.equal(calls, 1);
});

test("provider settings cache shares a short source-wide snapshot and refreshes changed switches", async () => {
  let calls = 0;
  let time = 0;
  let sourceEnabled = true;
  const enabled = createProviderEnabledResolver({
    isDatabaseConfigured: () => true,
    now: () => time,
    readSource: async () => { calls++; return sourceEnabled; },
  });
  assert.equal(await enabled("weather"), true);
  sourceEnabled = false;
  assert.equal(await enabled("ocean"), true);
  assert.equal(calls, 1);
  time = 5_000;
  assert.equal(await enabled("airQuality"), false);
  assert.equal(calls, 2);
});

test("a timed-out stale settings read cannot later re-enable a disabled source through cache", async () => {
  let release!: (value: boolean) => void;
  let calls = 0;
  const enabled = createProviderEnabledResolver({
    isDatabaseConfigured: () => true, timeoutMs: 10,
    readSource: async () => ++calls === 1 ? new Promise<boolean>((resolve) => { release = resolve; }) : false,
  });
  await assert.rejects(enabled("weather"), /timed out/i);
  release(true); // This old snapshot arrived after the administrator disabled the source.
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(await enabled("weather"), false);
  assert.equal(calls, 2);
});

test("settings cache age is measured from lookup start, including query latency", async () => {
  let time = 0, calls = 0;
  const enabled = createProviderEnabledResolver({
    isDatabaseConfigured: () => true, now: () => time,
    readSource: async () => { calls++; time += 1000; return calls === 1; },
  });
  assert.equal(await enabled("weather"), true);
  time = 5_000;
  assert.equal(await enabled("weather"), false);
  assert.equal(calls, 2);
});
