import assert from "node:assert/strict";
import { after, test } from "node:test";
import bcrypt from "bcrypt";
import express, { type ErrorRequestHandler, type Router } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import type { User } from "../db/schema.js";
import { issueCsrf } from "../auth/sessionSecurity.js";
import * as profileModule from "./profile.js";

interface ProfileChanges { username?: string; email?: string; passwordHash?: string }
interface ProfileRepository {
  findById(id: number): Promise<User | null>;
  update(id: number, changes: ProfileChanges): Promise<User | null>;
}
const createProfileRouter = (profileModule as unknown as {
  createProfileRouter: (options: { repository: ProfileRepository }) => Router;
}).createProfileRouter;
const jwtSecret = "profile-test-secret-which-is-not-a-real-secret";
const oldSecret = process.env.JWT_SECRET;
const oldClient = process.env.CLIENT_URL;
process.env.JWT_SECRET = jwtSecret;
process.env.CLIENT_URL = "http://localhost:5173";
after(() => {
  if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  if (oldClient === undefined) delete process.env.CLIENT_URL; else process.env.CLIENT_URL = oldClient;
});
const passwordHash = await bcrypt.hash("old-password", 4);
function state() {
  let user: User | null = {
    user_id: 7, username: "Original", email: "original@example.com", password_hash: passwordHash,
    google_sub: null, role: "user", created_at: new Date("2026-01-01T00:00:00Z"),
  };
  const changes: ProfileChanges[] = [];
  const repository: ProfileRepository = {
    async findById(id) { assert.equal(id, 7); return user; },
    async update(id, next) {
      assert.equal(id, 7); changes.push(next);
      if (!user) return null;
      user = { ...user, ...next, password_hash: next.passwordHash ?? user.password_hash };
      return user;
    },
  };
  return { repository, changes, setUser(value: User | null) { user = value; }, getUser() { return user!; } };
}
function token() { return jwt.sign({ userId: 7, role: "user" }, jwtSecret, { expiresIn: "1h" }); }
function app(repository: ProfileRepository) {
  const result = express();
  result.use(express.json());
  result.get("/csrf", (req, res) => { res.json({ csrfToken: issueCsrf(req, res, req.get("Authorization")!.slice(7)) }); });
  result.use("/api/profile", createProfileRouter({ repository }));
  result.use(((error, _req, res, _next) => { res.status(500).json({ error: "Internal server error" }); }) as ErrorRequestHandler);
  return result;
}

test("profile returns only the current user's public fields and denies guests/deleted accounts", async () => {
  assert.equal(typeof createProfileRouter, "function");
  const fixture = state();
  const target = app(fixture.repository);
  assert.equal((await request(target).get("/api/profile")).status, 401);
  const response = await request(target).get("/api/profile").set("Authorization", `Bearer ${token()}`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { user: {
    id: 7, username: "Original", email: "original@example.com", role: "user", createdAt: "2026-01-01T00:00:00.000Z",
  }, credentialVerification: { method: "password", verified: false } });
  assert.equal(response.headers["cache-control"], "no-store");
  fixture.setUser(null);
  assert.equal((await request(target).get("/api/profile").set("Authorization", `Bearer ${token()}`)).status, 401);
});

test("profile normalizes names/email and requires the existing password for credential changes", async () => {
  const fixture = state();
  const target = app(fixture.repository);
  const auth = `Bearer ${token()}`;
  assert.equal((await request(target).put("/api/profile").set("Authorization", auth).send({ email: "next@example.com" })).status, 400);
  assert.equal((await request(target).put("/api/profile").set("Authorization", auth).send({ email: "next@example.com", currentPassword: "wrong" })).status, 403);
  assert.equal(fixture.changes.length, 0);
  const response = await request(target).put("/api/profile").set("Authorization", auth).send({
    username: "  New name  ", email: "  NEXT@Example.COM  ", currentPassword: "old-password", password: "new-password",
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.user.username, "New name");
  assert.equal(response.body.user.email, "next@example.com");
  assert.equal(response.body.user.password_hash, undefined);
  assert.equal(await bcrypt.compare("new-password", fixture.getUser().password_hash!), true);
  assert.notEqual(fixture.getUser().password_hash, "new-password");
});

test("profile rejects unknown/protected fields, empty updates, malformed values, and bcrypt overflow", async () => {
  const fixture = state();
  const target = app(fixture.repository);
  for (const body of [
    {}, { role: "admin" }, { userId: 999, username: "Name" }, { avatar: "https://example.com" },
    { username: " " }, { username: "a".repeat(101) }, { email: "bad" },
    { password: "short", currentPassword: "old-password" },
    { password: "é".repeat(37), currentPassword: "old-password" },
    { email: "next@example.com", currentPassword: "a".repeat(73) },
  ]) {
    const response = await request(target).put("/api/profile").set("Authorization", `Bearer ${token()}`).send(body);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(fixture.changes.length, 0);
  const boundary = await request(target).put("/api/profile").set("Authorization", `Bearer ${token()}`)
    .send({ password: "é".repeat(36), currentPassword: "old-password" });
  assert.equal(boundary.status, 200);
  assert.equal(await bcrypt.compare("é".repeat(36), fixture.getUser().password_hash!), true);
});

test("profile cookie writes reject missing CSRF and accept a session-bound proof", async () => {
  const fixture = state();
  const target = app(fixture.repository);
  const session = token();
  const denied = await request(target).put("/api/profile").set("Cookie", `vantage_session=${session}`).send({ username: "Updated" });
  assert.equal(denied.status, 403);
  assert.equal(fixture.changes.length, 0);
  const bootstrap = await request(target).get("/csrf").set("Authorization", `Bearer ${session}`);
  const csrfCookie = (bootstrap.headers["set-cookie"] as unknown as string[])[0].split(";")[0];
  const allowed = await request(target).put("/api/profile")
    .set("Cookie", [`vantage_session=${session}`, csrfCookie])
    .set("Origin", "http://localhost:5173").set("X-CSRF-Token", bootstrap.body.csrfToken)
    .send({ username: "Updated" });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.user.username, "Updated");
});

test("profile does not turn a Google-only session into a local-password account", async () => {
  const fixture = state();
  fixture.setUser({ ...fixture.getUser(), password_hash: null, google_sub: "test-google-sub" });
  const response = await request(app(fixture.repository)).put("/api/profile").set("Authorization", `Bearer ${token()}`)
    .send({ password: "new-password", currentPassword: "anything" });
  assert.equal(response.status, 403);
  assert.equal(fixture.changes.length, 0);
});

test("profile reports duplicate email conflicts without exposing database details", async () => {
  const fixture = state();
  fixture.repository.update = async () => { throw Object.assign(new Error("sensitive sql"), { code: "23505" }); };
  const response = await request(app(fixture.repository)).put("/api/profile").set("Authorization", `Bearer ${token()}`)
    .send({ email: "taken@example.com", currentPassword: "old-password" });
  assert.equal(response.status, 409);
  assert.ok(!JSON.stringify(response.body).includes("sensitive sql"));
});
