// A person who presses "Cancel" on Google's screen (or whose login link expired) arrives at the
// callback in their browser. They should land on the app's /auth/callback page with an error
// code, not on raw JSON. Requests that don't ask for HTML still get Aamir's JSON errors.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import express from "express";
import request from "supertest";
import { GoogleAccountConflictError, GoogleAuthenticationError, type GoogleOAuthProvider } from "../src/auth/googleOAuth.js";
import type { User } from "../src/db/schema.js";
import { createAuthRouter } from "../src/routes/auth.js";

const saved = { secret: process.env.JWT_SECRET, client: process.env.CLIENT_URL, expires: process.env.JWT_EXPIRES_IN };
process.env.JWT_SECRET = "test-only-jwt-secret-with-at-least-32-characters";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.JWT_EXPIRES_IN = "1h";
after(() => {
  for (const [key, value] of [["JWT_SECRET", saved.secret], ["CLIENT_URL", saved.client], ["JWT_EXPIRES_IN", saved.expires]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const user = { user_id: 9, username: "G", email: "g@example.com", password_hash: null, google_sub: "sub", role: "user", created_at: new Date() } as User;

function app(exchangeCode: GoogleOAuthProvider["exchangeCode"], resolveGoogleUser: () => Promise<User> = async () => user) {
  const googleOAuth: GoogleOAuthProvider = {
    createAuthorizationRequest: async () => ({
      authorizationUrl: "https://accounts.google.test/authorize",
      state: "fixed-oauth-state",
      codeVerifier: "fixed-pkce-verifier-with-at-least-43-characters-123",
    }),
    exchangeCode,
  };
  const server = express();
  server.use("/api/auth", createAuthRouter({ googleOAuth, resolveGoogleUser }));
  return server;
}

const ok: GoogleOAuthProvider["exchangeCode"] = async () => ({ sub: "sub", email: "g@example.com", name: "G" });
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

async function callback(server: express.Express, query: Record<string, string>, accept: string) {
  const agent = request.agent(server);
  await agent.get("/api/auth/google");
  return agent.get("/api/auth/google/callback").query(query).set("Accept", accept);
}

test("browser: cancel, expired state, rejected and conflicting logins land on the app's error page", async () => {
  const cases: Array<[express.Express, Record<string, string>, string]> = [
    [app(ok), { error: "access_denied", state: "fixed-oauth-state" }, "failed"],
    [app(ok), { code: "c", state: "wrong-state" }, "state"],
    [app(async () => { throw new GoogleAuthenticationError(); }), { code: "c", state: "fixed-oauth-state" }, "failed"],
    [app(ok, async () => { throw new GoogleAccountConflictError(); }), { code: "c", state: "fixed-oauth-state" }, "conflict"],
  ];
  for (const [server, query, code] of cases) {
    const response = await callback(server, query, BROWSER);
    assert.equal(response.status, 303, code);
    assert.equal(response.headers.location, `http://localhost:5173/auth/callback#error=${code}`);
    assert.ok(!/vantage_session=[^;]/.test(String(response.headers["set-cookie"] ?? "")), "no session cookie on failure");
  }
});

test("API clients (no HTML in Accept) still get the JSON errors", async () => {
  const response = await callback(app(ok), { code: "c", state: "wrong-state" }, "application/json");
  assert.equal(response.status, 400);
  assert.deepEqual(response.body, { error: "Invalid OAuth state" });
});

test("success is unchanged: session cookie set and redirect to CLIENT_URL", async () => {
  const response = await callback(app(ok), { code: "c", state: "fixed-oauth-state" }, BROWSER);
  assert.equal(response.status, 303);
  assert.equal(response.headers.location, "http://localhost:5173/");
  assert.match(String(response.headers["set-cookie"]), /vantage_session=[^;]+; .*HttpOnly/);
});

test("browser: unexpected database failure redirects safely and logs the internal cause", async () => {
  const original = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => { logged.push(args); };
  try {
    const response = await callback(app(ok, async () => {
      throw new Error("connect ECONNREFUSED db.internal:5432");
    }), { code: "c", state: "fixed-oauth-state" }, BROWSER);
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, "http://localhost:5173/auth/callback#error=failed");
    assert.doesNotMatch(response.text + response.headers.location, /ECONNREFUSED|db\.internal|token=/);
    assert.ok(!/vantage_session=[^;]/.test(String(response.headers["set-cookie"] ?? "")));
    assert.equal(logged.length, 1, "retain server-side error diagnostics");
  } finally {
    console.error = original;
  }
});
