import assert from "node:assert/strict";
import { after, test } from "node:test";

import bcrypt from "bcrypt";
import express, { type Router } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import request from "supertest";

import type { User } from "../db/schema.js";
import type { GoogleIdentity, GoogleOAuthProvider } from "../auth/googleOAuth.js";
import { createProfileRouter, type ProfileRepository } from "./profile.js";
import * as googleOAuthModule from "../auth/googleOAuth.js";
import { createAuthRouter } from "./auth.js";

type ResolveGoogleUser = (identity: GoogleIdentity) => Promise<User>;
type CreateGoogleAuthRouter = (options: {
  googleOAuth: GoogleOAuthProvider;
  resolveGoogleUser: ResolveGoogleUser;
  findUserById: (userId: number) => Promise<User | null>;
}) => Router;

const createGoogleAuthRouter = createAuthRouter as unknown as CreateGoogleAuthRouter;
const GoogleAccountConflictError = (googleOAuthModule as unknown as {
  GoogleAccountConflictError: new () => Error;
}).GoogleAccountConflictError;
const GoogleAuthenticationError = (googleOAuthModule as unknown as {
  GoogleAuthenticationError: new () => Error;
}).GoogleAuthenticationError;
const jwtSecret = "test-only-jwt-secret-with-at-least-32-characters";
const originalJwtSecret = process.env.JWT_SECRET;
const originalJwtExpiresIn = process.env.JWT_EXPIRES_IN;
const originalClientUrl = process.env.CLIENT_URL;
const originalNodeEnv = process.env.NODE_ENV;

process.env.JWT_SECRET = jwtSecret;
process.env.JWT_EXPIRES_IN = "1h";
process.env.CLIENT_URL = "http://localhost:5173/globe";
process.env.NODE_ENV = "test";

after(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;

  if (originalJwtExpiresIn === undefined) delete process.env.JWT_EXPIRES_IN;
  else process.env.JWT_EXPIRES_IN = originalJwtExpiresIn;
  if (originalClientUrl === undefined) delete process.env.CLIENT_URL;
  else process.env.CLIENT_URL = originalClientUrl;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

function googleUser(overrides: Partial<User> = {}): User {
  return {
    user_id: 51,
    username: "Google User",
    email: "google@example.com",
    password_hash: null,
    google_sub: "google-subject-1",
    role: "user",
    created_at: new Date("2026-10-29T12:00:00.000Z"),
    ...overrides,
  };
}

function createTestApp(options: {
  exchangeCode?: GoogleOAuthProvider["exchangeCode"];
  resolveGoogleUser?: ResolveGoogleUser;
}) {
  const googleOAuth: GoogleOAuthProvider = {
    createAuthorizationRequest: async () => ({
      authorizationUrl: "https://accounts.google.test/authorize",
      state: "fixed-oauth-state",
      codeVerifier: "fixed-pkce-verifier-with-at-least-43-characters-123",
    }),
    exchangeCode:
      options.exchangeCode ??
      (async () => ({
        sub: "google-subject-1",
        email: "google@example.com",
        name: "Google User",
      })),
  };
  const app = express();
  app.use(
    "/api/auth",
    createGoogleAuthRouter({
      googleOAuth,
      resolveGoogleUser: options.resolveGoogleUser ?? (async () => googleUser()),
      findUserById: async (userId) => userId === 51 ? googleUser() : null,
    }),
  );
  return app;
}

test("GET /api/auth/google redirects with signed HttpOnly OAuth cookies", async () => {
  const response = await request(createTestApp({})).get("/api/auth/google");

  assert.equal(response.status, 302);
  assert.equal(response.headers.location, "https://accounts.google.test/authorize");
  const cookies = response.headers["set-cookie"] as unknown as string[];
  assert.equal(cookies.length, 2);
  assert.ok(cookies.some((cookie) => cookie.startsWith("vantage_google_state=")));
  assert.ok(cookies.some((cookie) => cookie.startsWith("vantage_google_verifier=")));
  assert.ok(cookies.every((cookie) => cookie.includes("=s%3A")));
  assert.ok(cookies.every((cookie) => cookie.includes("HttpOnly")));
  assert.ok(cookies.every((cookie) => cookie.includes("SameSite=Lax")));
  assert.equal(response.headers.location.includes("token="), false);
  assert.ok(cookies.every((cookie) => cookie.includes("Path=/api/auth/google")));
  assert.ok(cookies.every((cookie) => !cookie.includes("Domain=") && !cookie.includes("Secure")));
});

test("Google callback preserves state/PKCE and redirects with an HttpOnly JWT, never a URL/JSON token", async () => {
  let exchangedCode: string | undefined;
  let exchangedVerifier: string | undefined;
  let resolvedIdentity: GoogleIdentity | undefined;
  const app = createTestApp({
    exchangeCode: async (code, verifier) => {
      exchangedCode = code;
      exchangedVerifier = verifier;
      return {
        sub: "google-subject-1",
        email: "google@example.com",
        name: "Google User",
      };
    },
    resolveGoogleUser: async (identity) => {
      resolvedIdentity = identity;
      return googleUser();
    },
  });
  const agent = request.agent(app);

  await agent.get("/api/auth/google");
  const response = await agent
    .get("/api/auth/google/callback")
    .query({ code: "google-authorization-code", state: "fixed-oauth-state", next: "https://evil.example" });

  assert.equal(response.status, 303);
  assert.equal(exchangedCode, "google-authorization-code");
  assert.equal(
    exchangedVerifier,
    "fixed-pkce-verifier-with-at-least-43-characters-123",
  );
  assert.deepEqual(resolvedIdentity, {
    sub: "google-subject-1",
    email: "google@example.com",
    name: "Google User",
  });
  const cookies = response.headers["set-cookie"] as unknown as string[];
  for (const name of ["vantage_google_state", "vantage_google_verifier"]) {
    assert.ok(cookies.some((cookie) => cookie.startsWith(`${name}=;`) && cookie.includes("Path=/api/auth/google") && cookie.includes("1970")));
  }
  const cookie = cookies.find((value) => value.startsWith("vantage_session="));
  assert.ok(cookie);
  assert.ok(cookie.includes("HttpOnly") && cookie.includes("SameSite=Lax") && cookie.includes("Path=/"));
  assert.equal(cookie.includes("Domain="), false);
  assert.equal(cookie.includes("Secure"), false);
  const token = decodeURIComponent(cookie.split(";")[0].slice("vantage_session=".length));
  const payload = jwt.verify(token, jwtSecret) as JwtPayload;
  assert.equal(payload.userId, 51);
  assert.equal(payload.role, "user");
  assert.equal(response.headers.location, "http://localhost:5173/globe");
  assert.equal(response.headers.location.includes(token), false);
  assert.equal(response.body.token, undefined);
  assert.equal(response.text.includes(token), false);
  assert.equal(response.headers["cache-control"], "no-store");
  const restored = await agent.get("/api/auth/session");
  assert.equal(restored.status, 200);
  assert.equal(restored.body.user.id, 51);
  assert.equal(typeof restored.body.csrfToken, "string");
});

test("production OAuth success sets Secure cookies and redirects only to configured HTTPS frontend", async () => {
  process.env.NODE_ENV = "production";
  process.env.CLIENT_URL = "https://vantage.example/globe";
  try {
    const app = createTestApp({});
    const started = await request(app).get("/api/auth/google");
    const cookies = started.headers["set-cookie"] as unknown as string[];
    const response = await request(app).get("/api/auth/google/callback")
      .set("Cookie", cookies.map((cookie) => cookie.split(";")[0]))
      .query({ code: "code", state: "fixed-oauth-state" });
    assert.equal(response.status, 303);
    assert.equal(response.headers.location, "https://vantage.example/globe");
    const issued = response.headers["set-cookie"] as unknown as string[];
    assert.ok(issued.some((cookie) => cookie.startsWith("vantage_session=") && cookie.includes("Secure") && cookie.includes("HttpOnly")));
  } finally {
    process.env.NODE_ENV = "test";
    process.env.CLIENT_URL = "http://localhost:5173/globe";
  }
});

test("Google callback rejects missing or mismatched OAuth state before code exchange", async () => {
  let exchangeCount = 0;
  const app = createTestApp({
    exchangeCode: async () => {
      exchangeCount += 1;
      return { sub: "sub", email: "user@example.com", name: "User" };
    },
  });
  const agent = request.agent(app);

  await agent.get("/api/auth/google");
  const response = await agent
    .get("/api/auth/google/callback")
    .query({ code: "code", state: "wrong-state" });

  assert.equal(response.status, 400);
  assert.deepEqual(response.body, { error: "Invalid OAuth state" });
  assert.equal(exchangeCount, 0);
});

test("Google callback returns 401 when Google identity verification fails", async () => {
  const app = createTestApp({
    exchangeCode: async () => {
      throw new GoogleAuthenticationError();
    },
  });
  const agent = request.agent(app);

  await agent.get("/api/auth/google");
  const response = await agent
    .get("/api/auth/google/callback")
    .query({ code: "code", state: "fixed-oauth-state" });

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: "Google authentication failed" });
});

test("Google callback returns 409 instead of linking an existing email account", async () => {
  const app = createTestApp({
    resolveGoogleUser: async () => {
      throw new GoogleAccountConflictError();
    },
  });
  const agent = request.agent(app);

  await agent.get("/api/auth/google");
  const response = await agent
    .get("/api/auth/google/callback")
    .query({ code: "code", state: "fixed-oauth-state" });

  assert.equal(response.status, 409);
  assert.deepEqual(response.body, {
    error: "An account with this email already exists",
  });
});

test('OAuth callback rejects missing state, unsigned cookies, missing code, and consent denial', async () => {
  let exchanges = 0;
  const app = createTestApp({ exchangeCode: async () => {
    exchanges += 1;
    return { sub: 'subject', email: 'audit@example.com', name: 'Audit' };
  } });
  await request(app).get('/api/auth/google/callback').query({ code: 'code' }).expect(400);
  await request(app).get('/api/auth/google/callback')
    .set('Cookie', ['vantage_google_state=fixed-oauth-state', 'vantage_google_verifier=unsigned'])
    .query({ code: 'code', state: 'fixed-oauth-state' }).expect(400);
  for (const query of [{ state: 'fixed-oauth-state' }, { state: 'fixed-oauth-state', error: 'access_denied' }]) {
    const agent = request.agent(app);
    await agent.get('/api/auth/google').expect(302);
    const result = await agent.get('/api/auth/google/callback').query(query).expect(400);
    assert.ok((result.headers['set-cookie'] as unknown as string[]).every(cookie => cookie.includes('1970')));
  }
  assert.equal(exchanges, 0);
});

test('OAuth callback cannot be replayed after state cookies are consumed', async () => {
  let exchanges = 0;
  const app = createTestApp({ exchangeCode: async () => {
    exchanges += 1;
    return { sub: 'google-subject-1', email: 'google@example.com', name: 'Google User' };
  } });
  const agent = request.agent(app);
  await agent.get('/api/auth/google').expect(302);
  await agent.get('/api/auth/google/callback').query({ code: 'code', state: 'fixed-oauth-state' }).expect(303);
  await agent.get('/api/auth/google/callback').query({ code: 'code', state: 'fixed-oauth-state' }).expect(400);
  assert.equal(exchanges, 1);
});


function googleProfileApp() {
  let user = googleUser();
  let exchanged = 0;
  const repository: ProfileRepository = {
    async findById(id) { return id === user.user_id ? user : null; },
    async update(id, changes, expectedPasswordHash, expectedEmail) {
      if (id !== user.user_id || user.password_hash !== expectedPasswordHash ||
          (expectedEmail && user.email !== expectedEmail)) return null;
      user = {
        ...user, email: changes.email ?? user.email, username: changes.username ?? user.username,
        password_hash: changes.passwordHash ?? user.password_hash,
      };
      return user;
    },
  };
  const googleOAuth: GoogleOAuthProvider = {
    async createAuthorizationRequest(options) {
      const state = options?.verifyProfile ? "profile-state" : "login-state";
      return { state, codeVerifier: "fixture-verifier", authorizationUrl: "https://accounts.google.test/" + state };
    },
    async exchangeCode(code, verifier, options) {
      assert.equal(verifier, "fixture-verifier");
      if (code === "login") {
        assert.equal(options, undefined);
        return { sub: user.google_sub!, email: user.email, name: user.username };
      }
      exchanged++;
      assert.equal(options?.nonce, "profile-state");
      const now = Math.floor(Date.now() / 1000);
      const authenticatedAt = code === "missing-age" ? undefined : code === "stale" ? now - 600 : now;
      return { sub: code === "wrong-account" ? "other-sub" : user.google_sub!, email: user.email, name: user.username, authenticatedAt };
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/api/auth", createAuthRouter({
    googleOAuth, findUserById: repository.findById,
    findUserByEmail: async (email) => email === user.email ? user : null,
    resolveGoogleUser: async () => user,
  }));
  app.use("/api/profile", createProfileRouter({ repository }));
  return { app, exchanged: () => exchanged, user: () => user };
}

async function signInGoogle(target: ReturnType<typeof googleProfileApp>["app"]) {
  const agent = request.agent(target);
  await agent.get("/api/auth/google").expect(302);
  await agent.get("/api/auth/google/callback").query({ state: "login-state", code: "login" }).expect(303);
  return agent;
}

test("recent verification unlocks Google-only profile changes without replacing the login session", async () => {
  const fixture = googleProfileApp();
  const agent = await signInGoogle(fixture.app);
  const origin = "http://localhost:5173";
  const csrf = (await agent.get("/api/auth/csrf").expect(200)).body.csrfToken;
  const mutate = () => agent.put("/api/profile").set("Origin", origin).set("X-CSRF-Token", csrf);
  await mutate().send({ password: "new-password" }).expect(403);
  await agent.post("/api/auth/google/profile").set("Origin", origin).expect(403);
  await agent.post("/api/auth/google/profile").set("Origin", origin).set("X-CSRF-Token", csrf).expect(200);
  const callback = await agent.get("/api/auth/google/callback").query({ state: "profile-state", code: "fresh" }).expect(303);
  assert.equal(callback.headers.location, origin + "/globe?profileVerify=verified");
  const cookies = callback.headers["set-cookie"] as unknown as string[];
  assert.ok(cookies.some(cookie => cookie.startsWith("vantage_profile_verification=") &&
    cookie.includes("HttpOnly") && cookie.includes("Path=/api/profile")));
  assert.ok(cookies.every(cookie => !cookie.startsWith("vantage_session=")));

  const read = await agent.get("/api/profile").expect(200);
  assert.deepEqual(read.body.credentialVerification, { method: "google", verified: true });
  const changedEmail = await mutate().send({ email: "changed@example.com" }).expect(200);
  assert.deepEqual(changedEmail.body.credentialVerification, { method: "google", verified: false });
  assert.equal(changedEmail.body.user.email, "changed@example.com");
  await mutate().send({ password: "new-password" }).expect(403);
  await agent.post("/api/auth/google/profile").set("Origin", origin).set("X-CSRF-Token", csrf).expect(200);
  await agent.get("/api/auth/google/callback").query({ state: "profile-state", code: "fresh" }).expect(303);
  const changedPassword = await mutate().send({ password: "new-password" }).expect(200);
  assert.deepEqual(changedPassword.body.credentialVerification, { method: "password", verified: false });
  assert.ok(await bcrypt.compare("new-password", fixture.user().password_hash!));
  assert.equal((await agent.get("/api/auth/session").expect(200)).body.user.id, 51);

  const passwordAgent = request.agent(fixture.app);
  const guestCsrf = (await passwordAgent.get("/api/auth/csrf").expect(200)).body.csrfToken;
  const login = await passwordAgent.post("/api/auth/login")
    .set("Origin", origin).set("X-Auth-Mode", "cookie").set("X-CSRF-Token", guestCsrf)
    .send({ email: "changed@example.com", password: "new-password" }).expect(200);
  assert.equal(login.body.user.id, 51);
  assert.equal(login.body.token, undefined);
});

test("Google-only credential changes stay locked after stale, missing, wrong-account, and changed-session callbacks", async () => {
  const fixture = googleProfileApp();
  const agent = await signInGoogle(fixture.app);
  const origin = "http://localhost:5173";
  const csrf = (await agent.get("/api/auth/csrf").expect(200)).body.csrfToken;
  for (const [code, outcome] of [["stale", "recent-sign-in"], ["missing-age", "unavailable"], ["wrong-account", "failed"]]) {
    await agent.post("/api/auth/google/profile").set("Origin", origin).set("X-CSRF-Token", csrf).expect(200);
    const response = await agent.get("/api/auth/google/callback").query({ state: "profile-state", code }).expect(303);
    assert.equal(new URL(response.headers.location).searchParams.get("profileVerify"), outcome);
    assert.equal((await agent.get("/api/profile").expect(200)).body.credentialVerification.verified, false);
  }
  const start = await agent.post("/api/auth/google/profile").set("Origin", origin).set("X-CSRF-Token", csrf).expect(200);
  const signedGoogleCookies = (start.headers["set-cookie"] as unknown as string[])
    .filter(cookie => cookie.startsWith("vantage_google_")).map(cookie => cookie.split(";")[0]);
  const differentSession = jwt.sign({ userId: 51, role: "user" }, jwtSecret, { jwtid: "another-session", expiresIn: "1h" });
  const response = await request(fixture.app).get("/api/auth/google/callback")
    .set("Cookie", [...signedGoogleCookies, "vantage_session=" + differentSession])
    .query({ state: "profile-state", code: "fresh" }).expect(303);
  assert.equal(new URL(response.headers.location).searchParams.get("profileVerify"), "failed");
  assert.equal(fixture.exchanged(), 3);
});
