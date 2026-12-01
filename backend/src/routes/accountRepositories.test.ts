import assert from "node:assert/strict";
import { test } from "node:test";
import { newDb } from "pg-mem";
import type { Pool } from "pg";
import { createDatabaseAdminRepository } from "./admin.js";
import * as profileModule from "./profile.js";
import type { ProfileRepository } from "./profile.js";
import type { query } from "../db/client.js";

const createDatabaseProfileRepository = (profileModule as unknown as {
  createDatabaseProfileRepository: (runQuery: typeof query) => ProfileRepository;
}).createDatabaseProfileRepository;

function database() {
  const db = newDb();
  db.public.none(`
    CREATE TABLE users (
      user_id SERIAL PRIMARY KEY, username VARCHAR(100) NOT NULL, email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT, google_sub TEXT, role VARCHAR(20) NOT NULL DEFAULT 'user',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE data_sources (
      source_id SERIAL PRIMARY KEY, updated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
      name VARCHAR(100), category VARCHAR(100), is_enabled BOOLEAN DEFAULT TRUE,
      last_status VARCHAR(50), last_checked_at TIMESTAMP
    );
    INSERT INTO users(username, email, password_hash, role) VALUES
      ('First admin', 'admin@example.com', 'admin-secret-hash', 'admin'),
      ('Regular user', 'user@example.com', 'user-secret-hash', 'user'),
      ('Other admin', 'other@example.com', 'other-secret-hash', 'admin');
    INSERT INTO data_sources(name, category) VALUES ('Open-Meteo', 'weather');
  `);
  // pg-mem is single-threaded and does not implement PostgreSQL table locks.
  // All other SQL executes against real in-memory tables; production keeps the lock for concurrency safety.
  db.public.interceptQueries((sql) => /^LOCK TABLE users /i.test(sql) ? [] : null);
  const { Pool: MemoryPool } = db.adapters.createPg();
  return new MemoryPool() as unknown as Pool;
}

test("profile SQL binds values, updates only its owner, and refuses an obsolete password proof", async () => {
  assert.equal(typeof createDatabaseProfileRepository, "function");
  const pool = database();
  try {
    const repository = createDatabaseProfileRepository(pool.query.bind(pool) as typeof query);
    const updated = await repository.update(2, { username: "O'Brien', role='admin" }, "user-secret-hash");
    assert.equal(updated?.username, "O'Brien', role='admin");
    assert.equal(updated?.role, "user");
    assert.equal((await repository.findById(1))?.username, "First admin");
    assert.equal(await repository.update(2, { email: "attacker@example.com" }, "obsolete-hash"), null);
    assert.equal((await repository.findById(2))?.email, "user@example.com");
    await assert.rejects(repository.update(2, { email: "admin@example.com" }, "user-secret-hash"), { code: "23505" });
    await pool.query("INSERT INTO users (user_id, username, email, google_sub) VALUES (4, 'Google User', 'google@example.com', 'fixture-sub')");
    assert.equal((await repository.update(4, { email: "new@example.com" }, null, "google@example.com"))?.email, "new@example.com");
    assert.equal(await repository.update(4, { email: "other@example.com" }, null, "google@example.com"), null);
  } finally { await pool.end(); }
});

test("admin SQL applies role/deletion/source changes and enforces current actor/last-admin guards", async () => {
  const pool = database();
  try {
    const repository = createDatabaseAdminRepository(() => pool);
    const users = await repository.listUsers();
    assert.equal(users.length, 3);
    assert.equal("password_hash" in users[0], false);
    assert.equal(await repository.updateUserRole(2, "admin", 1), "updated");
    assert.equal((await repository.findUserById(2))?.role, "admin");
    assert.equal(await repository.deleteUser(3, 1), "deleted");
    assert.equal(await repository.findUserById(3), null);
    assert.equal(await repository.updateUserRole(2, "user", 1), "updated");
    assert.equal(await repository.deleteUser(1, 1), "last_admin");
    assert.equal(await repository.updateUserRole(1, "user", 2), "forbidden");
    assert.equal(await repository.deleteUser(999, 1), "not_found");
    const disabled = await repository.setDataSourceEnabled(1, false, 1);
    assert.equal(disabled?.is_enabled, false);
    assert.equal(disabled?.updated_by, 1);
    assert.equal(await repository.setDataSourceEnabled(1, true, 2), null);
    assert.equal((await repository.listDataSources())[0].is_enabled, false);
  } finally { await pool.end(); }
});
