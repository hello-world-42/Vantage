import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newDb } from "pg-mem";
import { createProviderEnabledResolver } from "./providerSettings.js";

test("new provider migration is additive, repeatable and preserves disabled sources", () => {
  const db = newDb({ noAstCoverageCheck: true });
  for (const name of ["001_initial_schema.sql", "002_seed_data_sources.sql", "004_add_location_sources.sql"]) {
    db.public.none(readFileSync(new URL(`./migrations/${name}`, import.meta.url), "utf8"));
  }
  db.public.none("UPDATE data_sources SET is_enabled = FALSE WHERE name = 'NASA FIRMS'");
  db.public.none(readFileSync(new URL("./migrations/004_add_location_sources.sql", import.meta.url), "utf8"));
  assert.equal(db.public.one("SELECT COUNT(*) AS n FROM data_sources").n, 10);
  assert.equal(db.public.one("SELECT is_enabled FROM data_sources WHERE name = 'NASA FIRMS'").is_enabled, false);
});

test("named subprovider settings reuse the same bounded cache as registered modules", async () => {
  const requested: string[] = [];
  const enabled = createProviderEnabledResolver({ isDatabaseConfigured: () => true, readSource: async (name) => {
    requested.push(name); return false;
  } });
  assert.equal(await enabled("wildfires"), false);
  assert.equal(await enabled.source("NASA FIRMS"), false);
  assert.equal(await enabled("volcanoes"), false);
  assert.equal(await enabled.source("N2YO"), false);
  assert.deepEqual(requested, ["NASA FIRMS", "Smithsonian GVP", "N2YO"]);
});
