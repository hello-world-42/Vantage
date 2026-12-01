import { deferred, json } from '../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useLocationData, type LocationData } from './useLocationData';
import type { MapSelection } from '../types';

const originalFetch = globalThis.fetch;
let root: Root | undefined;
let state: LocationData;
function Probe({ location }: { location: MapSelection | null }) {
  state = useLocationData(location);
  return createElement('output', null, state.status === 'ready' ? `${state.status}:${state.data.query.lat}` : state.status);
}
async function render(lat: number | null) {
  root ??= createRoot(document.getElementById('root')!);
  await act(async () => root!.render(createElement(Probe, { location: lat === null ? null : { lat, lng: 0, source: 'click' } })));
}
const data = (lat: number) => ({ query: { lat, lng: 0 }, cell: { key: 'test', lat, lng: 0, sizeDeg: 0.25 }, countryCode: null, modules: {}, generatedAt: '2026-11-20T12:00:00Z' });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; globalThis.fetch = originalFetch; });

test('rapid clicks debounce upstream work and never display the previous location while loading', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  globalThis.fetch = async (path) => { calls.push(String(path)); return json(data(Number(new URL(String(path), window.location.origin).searchParams.get('lat')))); };
  await render(null);
  await act(async () => t.mock.timers.tick(200));
  assert.deepEqual(calls, []);
  await render(1);
  await render(2);
  await act(async () => t.mock.timers.tick(199));
  assert.deepEqual(calls, []);
  await act(async () => t.mock.timers.tick(1));
  assert.deepEqual(calls, ['/api/location?lat=2&lng=0']);
  assert.equal(document.querySelector('output')?.textContent, 'ready:2');
  await render(3);
  assert.equal(document.querySelector('output')?.textContent, 'loading');
});

test('late responses from aborted requests cannot overwrite the latest selected point', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const old = deferred<Response>();
  let oldSignal: AbortSignal | undefined;
  globalThis.fetch = async (path, options) => {
    if (String(path).includes('lat=1&')) { oldSignal = options?.signal ?? undefined; return old.promise; }
    return json(data(2));
  };
  await render(1);
  await act(async () => t.mock.timers.tick(200));
  await render(2);
  assert.equal(oldSignal?.aborted, true);
  await act(async () => t.mock.timers.tick(200));
  assert.equal(document.querySelector('output')?.textContent, 'ready:2');
  await act(async () => { old.resolve(json(data(1))); await old.promise; });
  assert.equal(document.querySelector('output')?.textContent, 'ready:2');
});

test('request deadline aborts stalled work, exposes an error and allows retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stalled = deferred<Response>();
  let signal: AbortSignal | undefined;
  let attempts = 0;
  globalThis.fetch = async (_path, options) => { attempts++; signal = options?.signal ?? undefined; return attempts === 1 ? stalled.promise : json(data(1)); };
  await render(1);
  await act(async () => t.mock.timers.tick(200));
  await act(async () => t.mock.timers.tick(18_000));
  assert.equal(signal?.aborted, true);
  assert.equal(state.status, 'error');
  await act(async () => state.reload());
  await act(async () => t.mock.timers.tick(200));
  assert.equal(state.status, 'ready');
  await act(async () => { stalled.resolve(json(data(99))); await stalled.promise; });
  assert.equal(document.querySelector('output')?.textContent, 'ready:1');
});

test('unmount cancels both pending debounce and an in-flight request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  let signal: AbortSignal | undefined;
  const pending = deferred<Response>();
  globalThis.fetch = async (_path, options) => { calls++; signal = options?.signal ?? undefined; return pending.promise; };
  await render(1);
  await act(async () => root!.unmount()); root = undefined;
  await act(async () => t.mock.timers.tick(200));
  assert.equal(calls, 0);
  await render(2);
  await act(async () => t.mock.timers.tick(200));
  await act(async () => root!.unmount()); root = undefined;
  assert.equal(signal?.aborted, true);
  await act(async () => { pending.resolve(json(data(2))); await pending.promise; t.mock.timers.tick(18_000); });
  assert.equal(document.querySelector('output'), null);
});
