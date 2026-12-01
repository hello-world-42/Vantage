import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { AggregateLocation } from "../src/aggregator/aggregateLocation.js";

const fake: AggregateLocation = async ({ lat, lng }) => ({
  query: { lat, lng }, cell: { key: "fixture", lat, lng, sizeDeg: 0.25 },
  countryCode: null, modules: {}, generatedAt: new Date().toISOString(),
});

test("profile/admin routes are mounted and deny anonymous access before repository work", async () => {
  const app = createApp({ aggregateLocation: fake });
  for (const path of ["/api/profile", "/api/admin/users", "/api/admin/data-sources"]) {
    const response = await request(app).get(path);
    assert.equal(response.status, 401, path);
    assert.equal(response.headers["cache-control"], "no-store");
  }
});

test("favorites responses cannot enter shared caches, including unauthorized responses", async () => {
  const response = await request(createApp({ aggregateLocation: fake })).get("/api/favorites");
  assert.equal(response.status, 401);
  assert.equal(response.headers["cache-control"], "no-store");
});

test("login is rate limited before expensive password/DB work and keeps session/CSRF endpoints available", async () => {
  const app = createApp({ aggregateLocation: fake });
  for (let i = 0; i < 10; i++) {
    const response = await request(app).post("/api/auth/login").set("Origin", "http://localhost:5173").send({ email: "invalid" });
    assert.equal(response.status, 400);
  }
  const limited = await request(app).post("/api/auth/login").send({});
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers["retry-after"]) > 0);
  assert.equal(limited.headers["cache-control"], "no-store");
  assert.equal((await request(app).get("/api/auth/session")).status, 401);
  assert.equal((await request(app).get("/api/health")).status, 200);
});

test("public data quota is shared across endpoints and does not disable health", async () => {
  let calls = 0;
  const app = createApp({ aggregateLocation: async (input) => { calls++; return fake(input); } });
  for (let i = 0; i < 120; i++) assert.equal((await request(app).get("/api/location?lat=0&lng=0")).status, 200);
  assert.equal((await request(app).get("/api/location?lat=0&lng=0")).status, 429);
  assert.equal((await request(app).get("/api/geocode?q=Fixture")).status, 429);
  assert.equal((await request(app).get("/api/random")).status, 429);
  assert.equal(calls, 120);
  assert.equal((await request(app).get("/api/health")).status, 200);
});

test("profile mutation quota bounds password work without blocking profile reads", async () => {
  const app = createApp({ aggregateLocation: fake });
  for (let i = 0; i < 10; i++) assert.equal((await request(app).put("/api/profile").send({ username: "Fixture" })).status, 401);
  assert.equal((await request(app).put("/api/profile").send({ username: "Fixture" })).status, 429);
  assert.equal((await request(app).get("/api/profile")).status, 401);
});


test("same-origin serving loads SPA routes and assets while API misses remain JSON", async () => {
  const frontendDirectory = await mkdtemp(join(tmpdir(), "vantage-spa-test-"));
  try {
    await writeFile(join(frontendDirectory, "index.html"), "<!doctype html><title>Vantage Test</title>");
    await writeFile(join(frontendDirectory, "client.js"), "/* test bundle */");
    const app = createApp({ aggregateLocation: fake, frontendDirectory });
    for (const path of ["/", "/globe", "/auth/callback?profileVerify=verified"]) {
      const page = await request(app).get(path).expect("Content-Type", /html/).expect(200);
      assert.match(page.text, /Vantage Test/);
      assert.match(page.headers["content-security-policy"], /worker-src 'self' blob:/);
      assert.match(page.headers["content-security-policy"], /connect-src 'self' https:\/\/api\.mapbox\.com/);
      assert.equal(page.headers["cache-control"], "no-cache");
    }
    await request(app).get("/client.js").expect("Content-Type", /javascript/).expect(200);
    await request(app).get("/api/health").expect("Content-Type", /json/).expect(200);
    await request(app).get("/api/missing").expect("Content-Type", /json/).expect(404);
    await request(app).get("/missing.js").expect(404);
  } finally {
    await rm(frontendDirectory, { recursive: true, force: true });
  }
});
