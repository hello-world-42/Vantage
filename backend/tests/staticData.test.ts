import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fetchSkyConditions, validateStaticGrid, sampleStaticGrid } from '../src/modules/staticData/staticData.service.js';

// A deliberately tiny synthetic raster isolates edge behavior; shipped data is derived from public real rasters.
function fixture(kind: 'lightPollution' | 'population' = 'lightPollution') {
  return { version: 1, kind, width: 4, height: 2, west: -180, north: 90, resolutionDegrees: 90,
    source: 'Test source', sourceUrl: 'https://example.com/data', downloadUrl: 'https://example.com/data.tif',
    sourceSha256: 'a'.repeat(64), year: 2023, unit: kind === 'lightPollution' ? 'nW/cm²/sr' : 'people/km²',
    license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    method: 'Area-weighted mean over valid source pixels.', generatedAt: '2026-11-29T00:00:00Z',
    values: [0, 1, null, 3, 4, 5, 6, 7] };
}

test('static grid lookup preserves real zero and nodata and wraps the dateline consistently', () => {
  const grid = validateStaticGrid(fixture(), 'lightPollution');
  assert.equal(sampleStaticGrid(grid, 90, -180), 0);
  assert.equal(sampleStaticGrid(grid, 90, 180), 0);
  assert.equal(sampleStaticGrid(grid, -90, 180), 4);
  assert.equal(sampleStaticGrid(grid, 45, 45), null);
  assert.equal(sampleStaticGrid(grid, 0, -90), 5);
  assert.equal(sampleStaticGrid(grid, -90, 179.999), 7);
});

test('static grids reject invalid geometry, wrong units, missing provenance and corrupt values', () => {
  for (const change of [{ width: 3 }, { north: 91 }, { unit: 'Bortle' }, { year: 0 }, { sourceUrl: 'file:///secret' },
    { sourceSha256: '' }, { method: '' }, { license: '' }, { values: [1] }, { values: [-1,1,null,3,4,5,6,7] },
    { values: [NaN,1,null,3,4,5,6,7] }]) {
    assert.throws(() => validateStaticGrid({ ...fixture(), ...change }, 'lightPollution'));
  }
  assert.throws(() => validateStaticGrid(fixture(), 'population'));
  for (const [lat, lng] of [[91,0],[NaN,0],[0,181],[0,Infinity]]) assert.throws(() => sampleStaticGrid(validateStaticGrid(fixture(), 'lightPollution'), lat, lng));
});

test('missing and disabled static sources remain independent and never become fabricated zeros', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vantage-static-test-'));
  try {
    await writeFile(join(dir, 'population.json.gz'), gzipSync(JSON.stringify(fixture('population'))));
    const result = await fetchSkyConditions(50, -100, { dataDirectory: dir });
    assert.equal(result.data.lightPollution.status, 'unavailable');
    assert.equal(result.data.population.status, 'ok');
    if (result.data.population.status === 'ok') assert.equal(result.data.population.value, 0);
    const disabled = await fetchSkyConditions(50, -100, { dataDirectory: dir, enabled: { population: false } });
    assert.equal(disabled.data.population.status, 'disabled');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('corrupt source file does not suppress the other static source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vantage-static-test-'));
  try {
    await writeFile(join(dir, 'lightPollution.json.gz'), gzipSync(JSON.stringify(fixture())));
    await writeFile(join(dir, 'population.json.gz'), 'corrupt');
    const result = await fetchSkyConditions(50, -100, { dataDirectory: dir });
    assert.equal(result.data.lightPollution.status, 'ok');
    assert.equal(result.data.population.status, 'unavailable');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('bundled real grids have provenance and plausible independently measured city/remote samples', async () => {
  const city = await fetchSkyConditions(40.75, -73.98);
  for (const item of [city.data.population, city.data.lightPollution]) {
    assert.equal(item.status, 'ok');
    if (item.status === 'ok') { assert.ok(item.year >= 2020); assert.equal(item.resolutionDegrees, 0.25); assert.match(item.license, /CC BY/); }
  }
  if (city.data.population.status === 'ok') assert.ok(city.data.population.value > 1000);
  if (city.data.lightPollution.status === 'ok') assert.ok(city.data.lightPollution.value > 5);
  const desert = await fetchSkyConditions(24, 12);
  assert.equal(desert.data.lightPollution.status, 'ok');
  if (city.data.lightPollution.status === 'ok' && desert.data.lightPollution.status === 'ok') assert.ok(city.data.lightPollution.value > desert.data.lightPollution.value);
  const ocean = await fetchSkyConditions(0, -140);
  assert.equal(ocean.data.population.status, 'unavailable');
  const poles = await Promise.all([fetchSkyConditions(90, 180), fetchSkyConditions(-90, -180)]);
  for (const p of poles) assert.ok(JSON.stringify(p).length > 0);
});
