import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { Pool } from "pg";
import { createDatabaseAdminRepository, type UserMutationResult } from "../../src/routes/admin.js";

const migrations = [
  "001_initial_schema.sql",
  "002_seed_data_sources.sql",
  "003_google_oauth.sql",
  "004_add_location_sources.sql",
];

function requireLocalDatabase(): string {
  const value = process.env.VANTAGE_TEST_DATABASE_URL;
  if (!value) throw new Error("Set VANTAGE_TEST_DATABASE_URL to a disposable local PostgreSQL database.");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.searchParams.has("host") || url.searchParams.has("hostaddr")) {
    throw new Error("This integration test requires a local PostgreSQL connection.");
  }
  return value;
}

async function waitForBothMutationsToReachLock(pool: Pool) {
  const deadline = performance.now() + 4_000;
  while (performance.now() < deadline) {
    const { rows } = await pool.query<{ waiting: number }>(
      `SELECT COUNT(*)::int AS waiting FROM pg_locks
       WHERE relation = 'users'::regclass AND mode = 'ShareRowExclusiveLock' AND NOT granted`,
    );
    if (rows[0].waiting === 2) return;
    await wait(20);
  }
  assert.fail("Expected both administrator mutations to wait on the same PostgreSQL table lock.");
}

test("concurrent admin demotion and deletion preserve an administrator on PostgreSQL", async (t) => {
  const connectionString = requireLocalDatabase();
  const schema = "vantage_admin_test_" + randomUUID().replaceAll("-", "");
  const control = new Pool({ connectionString, connectionTimeoutMillis: 3_000 });
  const pool = new Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 3_000,
    options: `-c search_path=${schema} -c statement_timeout=8000`,
  });
  let schemaCreated = false;
  try {
    const { rows: versions } = await control.query<{ server_version: string }>("SHOW server_version");
    t.diagnostic("PostgreSQL " + versions[0].server_version);
    await control.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    for (const migration of migrations) {
      const url = new URL(`../../src/db/migrations/${migration}`, import.meta.url);
      await pool.query(await readFile(url, "utf8"));
    }
    const { rows: admins } = await pool.query<{ user_id: number }>(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ('Admin A', 'admin-a@example.test', 'fixture-a', 'admin'),
              ('Admin B', 'admin-b@example.test', 'fixture-b', 'admin')
       RETURNING user_id`,
    );
    const [first, second] = admins.map(({ user_id }) => user_id);
    const repository = createDatabaseAdminRepository(() => pool);

    // Hold the same lock briefly to prove both transactions have started before either can mutate.
    const blocker = await pool.connect();
    let mutations: Promise<PromiseSettledResult<UserMutationResult>[]>;
    try {
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
      mutations = Promise.allSettled([
        repository.updateUserRole(second, "user", first),
        repository.deleteUser(first, second),
      ]);
      await waitForBothMutationsToReachLock(pool);
    } finally {
      try { await blocker.query("ROLLBACK"); } finally { blocker.release(); }
    }

    const results = (await mutations).map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    assert.ok(
      (results[0] === "updated" && results[1] === "forbidden") ||
      (results[0] === "forbidden" && results[1] === "deleted"),
      `Expected exactly one mutation to win, received ${results.join(", ")}`,
    );

    const remaining = (await repository.listUsers()).filter((user) => user.role === "admin");
    assert.equal(remaining.length, 1);
    const winner = remaining[0].user_id;
    const loser = winner === first ? second : first;
    assert.equal(await repository.deleteUser(winner, winner), "last_admin");

    const source = (await repository.listDataSources()).find(({ name }) => name === "Open-Meteo");
    assert.ok(source);
    assert.equal(await repository.setDataSourceEnabled(source.source_id, false, loser), null);
    const changed = await repository.setDataSourceEnabled(source.source_id, false, winner);
    assert.equal(changed?.is_enabled, false);
    assert.equal(changed.updated_by, winner);
  } finally {
    try {
      await pool.end();
      if (schemaCreated) await control.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await control.end();
    }
  }
});
