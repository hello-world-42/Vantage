import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, RequestHandler, Response } from "express";
import * as rateLimitModule from "./rateLimit.js";

const createRateLimit = (rateLimitModule as unknown as {
  createRateLimit: (options: {
    windowMs: number; maxRequests: number; maxKeys?: number; now?: () => number;
  }) => RequestHandler;
}).createRateLimit;

function visit(handler: RequestHandler, ip: string) {
  let status = 200;
  let continued = false;
  const headers: Record<string, string> = {};
  const response = {
    set(name: string, value: string) { headers[name] = value; return this; },
    status(value: number) { status = value; return this; },
    json() { return this; },
  } as unknown as Response;
  handler({ ip } as Request, response, () => { continued = true; });
  return { status, continued, headers };
}

test("rate limiter blocks requests beyond the quota until the window expires", () => {
  assert.equal(typeof createRateLimit, "function");
  let time = 1_000;
  const limit = createRateLimit({ windowMs: 1_000, maxRequests: 2, now: () => time });
  assert.equal(visit(limit, "127.0.0.1").continued, true);
  assert.equal(visit(limit, "127.0.0.1").continued, true);
  const denied = visit(limit, "127.0.0.1");
  assert.equal(denied.status, 429);
  assert.equal(denied.continued, false);
  assert.equal(denied.headers["Retry-After"], "1");
  time = 2_000;
  assert.equal(visit(limit, "127.0.0.1").continued, true);
});

test("different clients have independent quotas and capacity never resets an existing quota", () => {
  let time = 0;
  const limit = createRateLimit({ windowMs: 1_000, maxRequests: 1, maxKeys: 2, now: () => time });
  assert.equal(visit(limit, "first").continued, true);
  assert.equal(visit(limit, "second").continued, true);
  assert.equal(visit(limit, "third").status, 429);
  assert.equal(visit(limit, "first").status, 429);
  time = 1_001;
  assert.equal(visit(limit, "third").continued, true);
});

test("rate limiter rejects invalid quota configuration", () => {
  for (const options of [
    { windowMs: 0, maxRequests: 1 },
    { windowMs: 1_000, maxRequests: 0 },
    { windowMs: 1_000, maxRequests: 1, maxKeys: -1 },
    { windowMs: Infinity, maxRequests: 1 },
  ]) assert.throws(() => createRateLimit(options), /positive safe integer/i);
});
