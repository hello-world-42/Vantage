import { deferred, dom, enter, json } from '../../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import Search from './Search';
import SavedLocations from '../favorites/SavedLocations';
import { AuthContext, type AuthContextValue } from '../../context/AuthContext';
import { AuthModalContext } from '../../context/AuthModalContext';

const user = { id: 7, username: 'Explorer', email: 'explorer@example.com', role: 'user' as const, createdAt: '2026-11-20T12:00:00Z' };
const place = { id: 'mapbox.london', name: 'London', context: 'England, United Kingdom', lat: 51.507, lng: -0.128 };
const favorite = { id: 11, label: place.name, latitude: place.lat, longitude: place.lng, country: null, city: null, savedAt: user.createdAt };
const originalFetch = globalThis.fetch;
let root: Root | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; globalThis.fetch = originalFetch; });

async function mount(signedIn: boolean, onSelect = () => {}, onLogin = () => {}, extra?: ReactNode, invalidateSession = onLogin) {
  const auth: AuthContextValue = { user: signedIn ? user : null, initializing: false, error: null, login: () => {}, logout: async () => {}, invalidateSession };
  root ??= createRoot(document.getElementById('root')!);
  await act(async () => root!.render(createElement(AuthContext.Provider, { value: auth },
    createElement(AuthModalContext.Provider, { value: { openAuth: onLogin, closeAuth: () => {} } },
      createElement(Search, { onSelect }), extra))));
}
async function query(value: string) {
  await act(async () => enter(document.querySelector('input')!, value));
}

test('guest search star opens login without selecting a place or writing a favorite', async () => {
  let selected = 0, logins = 0;
  globalThis.fetch = async (path) => { assert.match(String(path), /^\/api\/geocode\?/); return json({ results: [place] }); };
  await mount(false, () => selected++, () => logins++);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  const star = document.querySelector<HTMLButtonElement>('[aria-label="Save London"]');
  assert.ok(star, 'search results offer a save star');
  await act(async () => { star.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true })); star.click(); });
  assert.equal(logins, 1);
  assert.equal(selected, 0);
});

test('an old save response cannot invalidate a new login for the same account or clear its pending save', async () => {
  const old = deferred<Response>(), current = deferred<Response>();
  let posts = 0, invalidations = 0;
  const invalidate = () => invalidations++;
  globalThis.fetch = async (path, options) => {
    if (String(path).startsWith('/api/geocode?')) return json({ results: [place] });
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (options?.method === 'POST') return ++posts === 1 ? old.promise : current.promise;
    return json({ favorites: [] });
  };
  await mount(true, undefined, undefined, undefined, invalidate);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Save London"]')!.click());
  await mount(false, undefined, undefined, undefined, invalidate);
  await mount(true, undefined, undefined, undefined, invalidate);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Save London"]')!.click());
  assert.equal(posts, 2);
  await act(async () => { old.resolve(json({ error: 'Unauthorized' }, 401)); await old.promise; });
  assert.equal(invalidations, 0);
  assert.equal(document.querySelector<HTMLButtonElement>('[aria-label="Save London"]')?.disabled, true);
  await act(async () => { current.resolve(json({ favorite }, 201)); await current.promise; });
  assert.ok(document.querySelector('[aria-label="London is saved"]'));
});

test('authenticated search saves exact result once with CSRF and updates saved locations', async () => {
  let selected = 0, posts = 0, removed = false;
  const pending = deferred<Response>();
  globalThis.fetch = async (path, options) => {
    if (String(path).startsWith('/api/geocode?')) return json({ results: [place] });
    if (path === '/api/auth/csrf') return json({ csrfToken: 'session-proof' });
    if (path === '/api/favorites/11' && options?.method === 'DELETE') { removed = true; return new Response(null, { status: 204 }); }
    if (path === '/api/favorites' && options?.method === 'POST') {
      posts++;
      assert.equal(options.credentials, 'include');
      assert.equal(new Headers(options.headers).get('X-CSRF-Token'), 'session-proof');
      assert.deepEqual(JSON.parse(String(options.body)), { label: place.name, latitude: place.lat, longitude: place.lng });
      return pending.promise;
    }
    if (path === '/api/favorites') return json({ favorites: posts && !removed ? [favorite] : [] });
    throw new Error(`Unexpected request ${path}`);
  };
  await mount(true, () => selected++, () => {}, createElement(SavedLocations, { onSelect: () => {} }));
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  const star = document.querySelector<HTMLButtonElement>('[aria-label="Save London"]');
  assert.ok(star);
  await act(async () => { star.click(); star.click(); });
  assert.equal(posts, 1);
  assert.equal(selected, 0);
  await act(async () => { pending.resolve(json({ favorite }, 201)); await pending.promise; });
  assert.ok(document.querySelector('[aria-label="London is saved"]'));
  assert.ok(document.querySelector('[aria-label="Remove London from saved locations"]'));
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Remove London from saved locations"]')!.click());
  assert.ok(document.querySelector('[aria-label="Save London"]'), 'removing a saved place also resets its search star');
});

test('persisted six-decimal coordinates still mark the original geocode result as saved', async () => {
  const precisePlace = { ...place, lat: 51.50712345, lng: -0.12856789 };
  globalThis.fetch = async (path) => String(path).startsWith('/api/geocode?') ? json({ results: [precisePlace] })
    : json({ favorites: [{ ...favorite, latitude: 51.507123, longitude: -0.128568 }] });
  await mount(true);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  assert.ok(document.querySelector('[aria-label="London is saved"]'), 'database coordinate precision must not enable duplicate saves');
});

test('unmount aborts an outstanding favorite write and ignores a late success', async () => {
  const pending = deferred<Response>();
  let signal: AbortSignal | undefined;
  globalThis.fetch = async (path, options) => {
    if (String(path).startsWith('/api/geocode?')) return json({ results: [place] });
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (options?.method === 'POST') { signal = options.signal ?? undefined; return pending.promise; }
    return json({ favorites: [] });
  };
  await mount(true);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Save London"]')!.click());
  await act(async () => root!.unmount()); root = undefined;
  assert.equal(signal?.aborted, true);
  await act(async () => { pending.resolve(json({ favorite }, 201)); await pending.promise; });
  assert.equal(document.querySelector('[role="grid"]'), null);
});

test('failed favorite save is retryable and never reports a saved location', async () => {
  globalThis.fetch = async (path, options) => String(path).startsWith('/api/geocode?') ? json({ results: [place] })
    : path === '/api/auth/csrf' ? json({ csrfToken: 'proof' })
    : options?.method === 'POST' ? json({ error: 'Unavailable' }, 503) : json({ favorites: [] });
  await mount(true);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  const star = document.querySelector<HTMLButtonElement>('[aria-label="Save London"]');
  assert.ok(star);
  await act(async () => star.click());
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /save/i);
  assert.equal(star.disabled, false);
  assert.equal(document.querySelector('[aria-label="London is saved"]'), null);
});

test('query change hides old rows and an aborted late response cannot replace the latest results', async () => {
  const old = deferred<Response>();
  globalThis.fetch = async (path) => String(path).includes('Paris') ? old.promise : json({ results: [place] });
  await mount(false);
  await query('Paris');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  assert.match(document.querySelector('[role="grid"]')?.textContent ?? '', /London/);
  await act(async () => { old.resolve(json({ results: [{ ...place, id: 'paris', name: 'Paris' }] })); await old.promise; });
  assert.match(document.querySelector('[role="grid"]')?.textContent ?? '', /London/);
  assert.doesNotMatch(document.querySelector('[role="grid"]')?.textContent ?? '', /Paris/);
  await query('Berlin');
  assert.equal(document.querySelector('[role="grid"]'), null, 'stale rows cannot be selected during debounce');
});

test('editing surrounding whitespace preserves matching results without another provider request', async () => {
  let requests = 0;
  globalThis.fetch = async () => { requests++; return json({ results: [place] }); };
  await mount(false);
  await query('London');
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 270)); });
  assert.ok(document.querySelector('[role="grid"]'));
  await query(' London ');
  assert.ok(document.querySelector('[role="grid"]'), 'unchanged trimmed query keeps its results');
  assert.equal(requests, 1);
});
