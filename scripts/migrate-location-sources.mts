import "../backend/src/config/env.js";
import { readFile } from "node:fs/promises";
import { query, closeDatabasePool } from "../backend/src/db/client.js";

// Additive only: never overwrites an administrator's existing provider settings.
try {
  const sql = await readFile(new URL("../backend/src/db/migrations/004_add_location_sources.sql", import.meta.url), "utf8");
  await query(sql);
  console.log("Location provider source migration applied; existing settings preserved.");
} catch {
  console.error("Location provider source migration failed; verify the configured database and prior migrations.");
  process.exitCode = 1;
} finally {
  await closeDatabasePool();
}
