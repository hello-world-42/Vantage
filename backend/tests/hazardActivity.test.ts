import assert from 'node:assert/strict';
import test from 'node:test';
import { createAggregator } from '../src/aggregator/aggregateLocation.js';
import { createModuleRegistry } from '../src/aggregator/moduleRegistry.js';
import { createMemoryCache } from '../src/cache/memoryCache.js';
import { createVolcanoClient, parseVolcanoFeed } from '../src/modules/hazards/gvpVolcano.client.js';
import type { VolcanoData, WildfireData } from '@vantage/shared/modules/hazardActivity';

const date = 'Thu, 19 Nov 2026 03:26:11 -0500';
const feed = `<?xml version="1.0"?>
<rss xmlns:georss="http://www.georss.org/georss"><channel>
  <pubDate>${date}</pubDate>
  <item>
    <title>Fixture &amp; Reef (Tonga) - Report for 12 November-18 November 2026 - New Eruptive Activity</title>
    <description><![CDATA[<p>Fixture report.</p>]]></description>
    <guid>https://volcano.si.edu/reports_weekly.cfm#vn_243018</guid>
    <pubDate>${date}</pubDate>
    <georss:point>-22.846 179.9</georss:point>
  </item>
</channel></rss>`;
const firmsHeader = 'latitude,longitude,acq_date,acq_time,confidence,frp,satellite,instrument';

test('weekly GeoRSS parses names and coordinates and rejects malformed reports or a document type', () => {
  const result = parseVolcanoFeed(feed);
  assert.equal(result.reports[0].name, 'Fixture & Reef');
  assert.equal(result.reports[0].description, 'Fixture report.');
  assert.equal(result.reports[0].lng, 179.9);
  assert.equal(result.reports[0].activity, 'New Eruptive Activity');
  assert.throws(() => parseVolcanoFeed(feed.replace('179.9', '181')));
  assert.throws(() => parseVolcanoFeed(feed.replace('https://volcano.si.edu/', 'https://example.org/')));
  assert.throws(() => parseVolcanoFeed(feed.replace('<rss', '<!DOCTYPE rss><rss')));
});

test('volcano reports share one global request, filter across the date line and identify aged reports', async () => {
  let requests = 0;
  const fetchVolcanoes = createVolcanoClient();
  const options = {
    now: () => Date.parse('2026-11-30T12:00:00Z'),
    fetch: async () => { requests++; return new Response(feed); },
  };
  const [near, far] = await Promise.all([
    fetchVolcanoes(-22.846, -179.9, options),
    fetchVolcanoes(33.75, -84.39, options),
  ]);
  assert.equal(requests, 1);
  assert.equal(near.data.reports[0].id, '243018');
  assert.ok(near.data.reports[0].distanceKm < 25);
  assert.equal(near.data.stale, true);
  assert.deepEqual(far.data.reports, []);
});

test('location dashboard preserves a FIRMS detection when volcano feed is unavailable', async (t) => {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const time = now.slice(11, 16).replace(':', '');
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    if (input.hostname === 'volcano.si.edu') return new Response(null, { status: 503 });
    assert.equal(input.hostname, 'firms.modaps.eosdis.nasa.gov');
    return new Response(`${firmsHeader}\n33.75,-84.39,${today},${time},n,0,N20,VIIRS`);
  });
  const modules = createModuleRegistry({ firmsMapKey: 'fixture-key' })
    .filter(({ id }) => id === 'wildfires' || id === 'volcanoes');
  const aggregate = createAggregator({ modules, cache: createMemoryCache(), logError: () => {} });
  const result = await aggregate({ lat: 33.75, lng: -84.39 });
  assert.equal(result.modules.volcanoes?.status, 'error');
  const wildfire = result.modules.wildfires;
  assert.ok(wildfire?.status === 'ok');
  const hotspot = (wildfire.data as WildfireData).hotspots[0];
  assert.equal(hotspot.confidence, 'nominal');
  assert.equal(hotspot.fireRadiativePowerMW, 0);
  assert.doesNotMatch(JSON.stringify(result), /fixture-key/);
});

test('location dashboard keeps an empty volcano result distinct from unavailable fire data', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: URL) => {
    assert.equal(input.hostname, 'volcano.si.edu');
    return new Response(feed);
  });
  const modules = createModuleRegistry({}).filter(({ id }) => id === 'wildfires' || id === 'volcanoes');
  const aggregate = createAggregator({ modules, cache: createMemoryCache() });
  const result = await aggregate({ lat: 33.75, lng: -84.39 });
  assert.equal(result.modules.wildfires?.status, 'not_applicable');
  const volcano = result.modules.volcanoes;
  assert.ok(volcano?.status === 'ok');
  assert.deepEqual((volcano.data as VolcanoData).reports, []);
});
