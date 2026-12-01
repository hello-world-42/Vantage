import assert from "node:assert/strict";
import { after, test } from "node:test";
import express, { type ErrorRequestHandler, type Router } from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import type { DataSource, User } from "../db/schema.js";
import { issueCsrf } from "../auth/sessionSecurity.js";
import * as adminModule from "./admin.js";

type PublicUser = Pick<User, "user_id" | "username" | "email" | "role" | "created_at">;
type UserMutationResult = "updated" | "deleted" | "not_found" | "last_admin" | "forbidden";
interface AdminRepository {
  findUserById(id: number): Promise<PublicUser | null>;
  listUsers(): Promise<PublicUser[]>;
  updateUserRole(id: number, role: User["role"], actorId: number): Promise<UserMutationResult>;
  deleteUser(id: number, actorId: number): Promise<UserMutationResult>;
  listDataSources(): Promise<DataSource[]>;
  setDataSourceEnabled(id: number, isEnabled: boolean, actorId: number): Promise<DataSource | null>;
}
const createAdminRouter = (adminModule as unknown as {
  createAdminRouter: (options: { repository: AdminRepository }) => Router;
}).createAdminRouter;
const jwtSecret = "admin-test-secret-which-is-not-a-real-secret";
const oldSecret = process.env.JWT_SECRET;
const oldClient = process.env.CLIENT_URL;
process.env.JWT_SECRET = jwtSecret;
process.env.CLIENT_URL = "http://localhost:5173";
after(() => {
  if (oldSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldSecret;
  if (oldClient === undefined) delete process.env.CLIENT_URL; else process.env.CLIENT_URL = oldClient;
});
function authorization(id = 1, role: "user" | "admin" = "admin") {
  return `Bearer ${jwt.sign({ userId: id, role }, jwtSecret, { expiresIn: "1h" })}`;
}
function fixture() {
  const users: PublicUser[] = [
    { user_id: 1, username: "Admin", email: "admin@example.com", role: "admin", created_at: new Date("2026-01-01Z") },
    { user_id: 2, username: "User", email: "user@example.com", role: "user", created_at: new Date("2026-01-01Z") },
  ];
  const sources: DataSource[] = [{
    source_id: 1, name: "Open-Meteo", category: "weather", is_enabled: true,
    updated_by: null, last_status: null, last_checked_at: null,
  }];
  const repository: AdminRepository = {
    async findUserById(id) { return users.find((u) => u.user_id === id) ?? null; },
    async listUsers() { return users; },
    async updateUserRole(id, role, actorId) {
      assert.equal(actorId, 1);
      const user = users.find((u) => u.user_id === id);
      if (!user) return "not_found";
      user.role = role; return "updated";
    },
    async deleteUser(id, actorId) {
      assert.equal(actorId, 1);
      const index = users.findIndex((u) => u.user_id === id);
      if (index < 0) return "not_found";
      users.splice(index, 1); return "deleted";
    },
    async listDataSources() { return sources; },
    async setDataSourceEnabled(id, isEnabled, actorId) {
      const source = sources.find((s) => s.source_id === id);
      if (!source) return null;
      source.is_enabled = isEnabled; source.updated_by = actorId; return source;
    },
  };
  return { users, sources, repository };
}
function app(repository: AdminRepository) {
  const result = express();
  result.use(express.json());
  result.get("/csrf", (req, res) => res.json({ csrfToken: issueCsrf(req, res, req.get("Authorization")!.slice(7)) }));
  result.use("/api/admin", createAdminRouter({ repository }));
  result.use(((_error, _req, res, _next) => res.status(500).json({ error: "Internal server error" })) as ErrorRequestHandler);
  return result;
}

test("admin endpoints deny guests, normal users, and stale privileged JWTs", async () => {
  assert.equal(typeof createAdminRouter, "function");
  const data = fixture();
  const target = app(data.repository);
  for (const path of ["/users", "/data-sources"]) {
    assert.equal((await request(target).get(`/api/admin${path}`)).status, 401);
    assert.equal((await request(target).get(`/api/admin${path}`).set("Authorization", authorization(2, "user"))).status, 403);
    assert.equal((await request(target).get(`/api/admin${path}`).set("Authorization", authorization(2))).status, 403);
    assert.equal((await request(target).get(`/api/admin${path}`).set("Authorization", authorization(99))).status, 403);
  }
});

test("admin lists sanitized users, changes roles, deletes users, and validates IDs/roles", async () => {
  const data = fixture();
  const target = app(data.repository);
  const auth = authorization();
  const listed = await request(target).get("/api/admin/users").set("Authorization", auth);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.body.users[1], {
    id: 2, username: "User", email: "user@example.com", role: "user", createdAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(listed.headers["cache-control"], "no-store");
  for (const [id, body] of [["2", { role: "owner" }], ["2", { role: "admin", password: "inject" }], ["2147483648", { role: "admin" }], ["1 OR 1=1", { role: "admin" }]] as const) {
    assert.equal((await request(target).patch(`/api/admin/users/${encodeURIComponent(id)}`).set("Authorization", auth).send(body)).status, 400);
  }
  assert.equal((await request(target).patch("/api/admin/users/2").set("Authorization", auth).send({ role: "admin" })).status, 200);
  assert.equal(data.users[1].role, "admin");
  assert.equal((await request(target).delete("/api/admin/users/2").set("Authorization", auth)).status, 204);
  assert.equal(data.users.length, 1);
  assert.equal((await request(target).delete("/api/admin/users/999").set("Authorization", auth)).status, 404);
});

test("admin cannot delete or demote its own account or remove the last administrator", async () => {
  const data = fixture();
  const target = app(data.repository);
  assert.equal((await request(target).delete("/api/admin/users/1").set("Authorization", authorization())).status, 409);
  assert.equal((await request(target).patch("/api/admin/users/1").set("Authorization", authorization()).send({ role: "user" })).status, 409);
  assert.equal(data.users[0].role, "admin");
  data.repository.deleteUser = async () => "last_admin";
  assert.equal((await request(target).delete("/api/admin/users/2").set("Authorization", authorization())).status, 409);
});

test("admin enables/disables existing sources and records the actor without accepting mass assignment", async () => {
  const data = fixture();
  const target = app(data.repository);
  const listed = await request(target).get("/api/admin/data-sources").set("Authorization", authorization());
  assert.equal(listed.status, 200);
  assert.equal(listed.body.dataSources[0].isEnabled, true);
  const disabled = await request(target).patch("/api/admin/data-sources/1").set("Authorization", authorization()).send({ isEnabled: false });
  assert.equal(disabled.status, 200);
  assert.equal(disabled.body.dataSource.isEnabled, false);
  assert.equal(data.sources[0].updated_by, 1);
  for (const body of [{ isEnabled: "false" }, { isEnabled: true, updatedBy: 99 }, {}]) {
    assert.equal((await request(target).patch("/api/admin/data-sources/1").set("Authorization", authorization()).send(body)).status, 400);
  }
  assert.equal((await request(target).patch("/api/admin/data-sources/999").set("Authorization", authorization()).send({ isEnabled: true })).status, 404);
});

test("admin cookie mutations enforce CSRF before changing users or source settings", async () => {
  const data = fixture();
  const target = app(data.repository);
  const auth = authorization();
  const sessionCookie = `vantage_session=${auth.slice(7)}`;
  const denied = await request(target).patch("/api/admin/data-sources/1").set("Cookie", sessionCookie).send({ isEnabled: false });
  assert.equal(denied.status, 403);
  assert.equal(data.sources[0].is_enabled, true);
  const bootstrap = await request(target).get("/csrf").set("Authorization", auth);
  const csrfCookie = (bootstrap.headers["set-cookie"] as unknown as string[])[0].split(";")[0];
  const changed = await request(target).patch("/api/admin/data-sources/1")
    .set("Cookie", [sessionCookie, csrfCookie]).set("Origin", "http://localhost:5173")
    .set("X-CSRF-Token", bootstrap.body.csrfToken).send({ isEnabled: false });
  assert.equal(changed.status, 200);
  assert.equal(data.sources[0].is_enabled, false);
});
