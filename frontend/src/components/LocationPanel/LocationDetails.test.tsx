import '../../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { LocationResponse, ModuleResult } from '@vantage/shared';
import type { WildfireData } from '@vantage/shared/modules/hazardActivity';
import type { SpaceData } from '@vantage/shared/modules/space';
import ModuleCard from '../modules/ModuleCard';
import LocationDetails from './LocationDetails';

let root: Root | undefined;
async function render(node: React.ReactNode) {
  root ??= createRoot(document.getElementById('root')!);
  await act(async () => root!.render(node));
}
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; });

test('ModuleCard renders all five states, invokes content only for usable data and retries errors', async () => {
  let contentCalls = 0, retries = 0;
  const cases: [ModuleResult<{ value: string }> | undefined, string][] = [
    [undefined, 'Loading Weather'],
    [{ status: 'not_applicable', reason: 'No marine coverage inland.' }, 'No marine coverage inland.'],
    [{ status: 'disabled' }, 'This data source is turned off right now.'],
    [{ status: 'error', message: 'Provider unavailable.' }, 'Provider unavailable.'],
    [{ status: 'ok', source: 'Test provider', fetchedAt: '2026-11-20T12:00:00Z', data: { value: '21 °C' } }, '21 °C'],
  ];
  for (const [result, message] of cases) {
    await render(createElement(ModuleCard<{ value: string }>, {
      title: 'Weather', result, onRetry: () => retries++, children: (value, meta) => {
        contentCalls++; assert.equal(meta.source, 'Test provider'); return createElement('p', null, value.value);
      },
    }));
    assert.ok(document.body.textContent?.includes(message));
    assert.equal(document.querySelector('section')?.getAttribute('aria-busy'), String(!result));
    if (result?.status === 'error') await act(async () => document.querySelector<HTMLButtonElement>('button')!.click());
  }
  assert.equal(contentCalls, 1);
  assert.equal(retries, 1);
  assert.match(document.body.textContent ?? '', /Source: Test provider/);
});

test('dashboard renders location context, module views, attribution, units and UTC event times', async () => {
  const fetchedAt = '2026-11-20T12:00:00Z';
  const ok = <T,>(data: T) => ({ status: 'ok' as const, data, source: 'Fixture provider', fetchedAt });
  const response: LocationResponse = {
    query: { lat: 40.1, lng: -74.1 }, cell: { key: '0.25:fixture', lat: 40.125, lng: -74.125, sizeDeg: 0.25 }, countryCode: 'US', generatedAt: fetchedAt,
    location: ok({ name: 'New York', city: 'New York', region: 'New York', country: 'United States', countryCode: 'US' }),
    modules: {
      weather: ok({ weatherCode: 0, temperature: 20, feelsLike: 19, humidity: 55, windSpeed: 10, windDirection: 180, precipitation: 0, intervalSeconds: 900, dailyUvMax: { dateUtc: '2026-11-20', index: 3 }, validAt: fetchedAt, units: { temperature: '°C', humidity: '%', windSpeed: 'km/h', windDirection: '°', precipitation: 'mm' } }),
      airQuality: { status: 'error', message: 'Air quality unavailable for this test.' },
      astronomy: ok({ dateUtc: '2026-11-20', calculatedAt: fetchedAt, sunrise: fetchedAt, sunset: fetchedAt, dawn: null, dusk: null, solarNoon: fetchedAt, moonrise: null, moonset: null, moonIlluminatedFraction: 0.5, moonPhase: 0.25, moonAlwaysUp: false, moonAlwaysDown: true }),
      earthquakes: ok({ query: { radiusKm: 250, minMagnitude: 2.5, startTime: fetchedAt, endTime: fetchedAt }, earthquakes: [{ id: 'q1', magnitude: 3.5, place: 'Off the coast', occurredAt: fetchedAt, distanceKm: 100, depthKm: 10, url: 'https://earthquake.usgs.gov/test' }], possiblyTruncated: false }),
      hazards: ok({ alerts: [] }),
      wildfires: ok<WildfireData>({
        kind: 'wildfires',
        query: { lat: 40.125, lng: -74.125, radiusKm: 50, startTime: fetchedAt, endTime: fetchedAt, source: 'VIIRS_NOAA20_NRT', dayRange: 2 },
        hotspots: [], returnedCount: 0, truncated: false, latestObservationAt: null, coverage: 'Fixture coverage',
        attribution: { text: 'NASA FIRMS / LANCE', url: 'https://firms.modaps.eosdis.nasa.gov/' },
      }),
      volcanoes: { status: 'error', message: 'Volcano feed temporarily unavailable.' },
      space: ok<SpaceData>({
        satellites: { status: 'disabled' },
        launches: { status: 'error', message: 'Launch feed temporarily unavailable.' },
        aurora: ok({ probabilityPercent: 0, observationTime: fetchedAt, forecastTime: fetchedAt,
          sample: { lat: 40, lng: -74, distanceKm: 10 }, attributionUrl: 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast' }),
      }),
      skyConditions: ok({
        lightPollution: { status: 'ok', value: 0, unit: 'nW/cm²/sr', year: 2023, resolutionDegrees: 0.25, source: 'VIIRS', sourceUrl: 'https://doi.org/10.3390/rs13050922', license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
        population: { status: 'unavailable', reason: 'Population coverage unavailable.' },
      }),
      ocean: ok({ waveHeight: 1.5, waveDirection: 180, wavePeriod: 8, validAt: fetchedAt, units: { waveHeight: 'm', waveDirection: '°', wavePeriod: 's' } }),
    },
  };
  await render(createElement(LocationDetails, { state: { status: 'ready', data: response, reload: () => {} } }));
  const text = document.body.textContent ?? '';
  for (const expected of ['City / municipality', 'New York', 'United States', '0.25° grid', '40.125°', 'Clear sky', '20.0 °C', 'Air quality unavailable', 'No event available', 'First quarter', '3.5', 'No active NWS alerts', '1.5 m', 'UTC', 'Sky conditions', '0.00 nW/cm²/sr', 'Population coverage unavailable.', 'ISS passes', 'This data source is turned off.', 'Launch feed temporarily unavailable.', 'Model probability0%', 'No satellite fire detections returned', 'Volcano feed temporarily unavailable.']) assert.ok(text.includes(expected), expected);
  assert.equal(text.includes('"weatherCode"'), false, 'raw JSON is never shown');
  assert.ok(document.querySelector('a[href="https://open-meteo.com/en/docs/"]'));
  assert.ok(document.querySelector('a[href="https://earthquake.usgs.gov/test"]'));
});

test('dashboard request failure provides retry and missing geography has an explicit fallback', async () => {
  let retries = 0;
  await render(createElement(LocationDetails, { state: { status: 'error', reload: () => retries++ } }));
  await act(async () => document.querySelector<HTMLButtonElement>('button')!.click());
  assert.equal(retries, 1);
  await render(createElement(LocationDetails, { state: { status: 'ready', reload: () => {}, data: {
    query: { lat: 0, lng: 0 }, cell: { key: 'test', lat: 0.125, lng: 0.125, sizeDeg: 0.25 }, countryCode: null, modules: {}, generatedAt: '2026-11-20T12:00:00Z',
  } } }));
  assert.match(document.body.textContent ?? '', /City and country information is unavailable/);
  assert.match(document.body.textContent ?? '', /No environmental data is available/);
});
