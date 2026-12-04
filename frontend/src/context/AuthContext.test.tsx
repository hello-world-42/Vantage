import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement, StrictMode, type ReactNode } from 'react';
import AuthCallbackPage from '../pages/AuthCallbackPage';
import { createRoot, type Root } from 'react-dom/client';
import { AuthProvider } from './AuthContext';
import { useAuth } from '../hooks/useAuth';
import { AuthModalProvider } from './AuthModalContext';
import TopBar from '../components/TopBar';
import SavedLocations from '../components/favorites/SavedLocations';

const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:5173' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
const originalFetch = globalThis.fetch;
let root: Root;
afterEach(async () => { if (root) await act(async () => root.unmount()); globalThis.fetch = originalFetch; localStorage.clear(); window.history.replaceState(null, '', '/'); });
const user = { id: 51, username: 'Google User', email: 'google@example.com', role: 'user', createdAt: '2026-10-29T12:00:00.000Z' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function Logout() { const { logout } = useAuth(); return createElement('button', { onClick: () => void logout() }, 'End session'); }
async function mount(extra?: ReactNode) {
  root = createRoot(document.getElementById('root')!);
  await act(async () => { root.render(createElement(StrictMode, null, createElement(AuthProvider, null, createElement(AuthModalProvider, null, createElement(TopBar), createElement(SavedLocations, { onSelect: () => {} }), createElement(Logout), extra)))); });
}

test('OAuth redirect restores server identity without localStorage and enables cookie-protected favorites', async () => {
  let resolveSession!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { resolveSession = resolve; });
  globalThis.fetch = async (path, options) => {
    assert.equal(options?.credentials, 'same-origin');
    if (path === '/api/auth/session') return (await pending).clone();
    if (path === '/api/favorites') return json({ favorites: [{ id: 1, label: 'London', latitude: 51, longitude: 0, country: 'UK', city: 'London', savedAt: user.createdAt }] });
    throw new Error(`Unexpected request ${path}`);
  };
  await mount();
  assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
  assert.equal(document.body.textContent?.includes('Register'), false);
  await act(async () => { resolveSession(json({ user, csrfToken: 'session-proof' })); await pending; });
  assert.ok(document.querySelector('[aria-label="Account menu for Google User"]'));
  assert.ok(document.body.textContent?.includes('London'));
  assert.equal(localStorage.getItem('vantage.auth'), null);
});

test('expired session ignores cached identity and displays guest controls', async () => {
  localStorage.setItem('vantage.auth', JSON.stringify({ token: 'old.jwt.value', user }));
  globalThis.fetch = async () => json({ error: 'Unauthorized' }, 401);
  await mount();
  assert.ok(document.body.textContent?.includes('Register'));
  assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
  assert.equal(localStorage.getItem('vantage.auth'), null);
});

test('logout calls the backend with credentials and CSRF before clearing authenticated UI', async () => {
  let loggedOut = false;
  globalThis.fetch = async (path, options) => {
    assert.equal(options?.credentials, 'same-origin');
    if (path === '/api/auth/session') return json({ user, csrfToken: 'session-proof' });
    if (path === '/api/favorites') return json({ favorites: [] });
    if (path === '/api/auth/csrf') return json({ csrfToken: 'logout-proof' });
    if (path === '/api/auth/logout') {
      assert.equal(options?.method, 'POST');
      assert.equal(new Headers(options?.headers).get('X-CSRF-Token'), 'logout-proof');
      loggedOut = true;
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request ${path}`);
  };
  await mount();
  await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'End session')!.click(); });
  assert.equal(loggedOut, true);
  assert.ok(document.body.textContent?.includes('Register'));
});


test('callback waits for the cookie session and navigates without URL credentials', async () => {
  window.history.replaceState(null, '', '/auth/callback');
  globalThis.fetch = async (path) => {
    if (path === '/api/auth/session') return json({ user, csrfToken: 'session-proof' });
    if (path === '/api/favorites') return json({ favorites: [] });
    throw new Error(`Unexpected request ${path}`);
  };
  await mount(createElement(AuthCallbackPage));
  assert.equal(window.location.pathname, '/globe');
  assert.equal(window.location.hash, '');
  assert.ok(document.querySelector('[aria-label="Account menu for Google User"]'));
});

test('callback cannot authenticate a forged user/token fragment without a server session', async () => {
  window.history.replaceState(null, '', '/auth/callback#token=forged.jwt.value&user=forged');
  globalThis.fetch = async () => json({ error: 'Unauthorized' }, 401);
  await mount(createElement(AuthCallbackPage));
  assert.equal(window.location.pathname, '/auth/callback');
  assert.equal(window.location.hash, '');
  assert.ok(document.body.textContent?.includes('Couldn’t log you in'));
  assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
});

test('session lookup failure reports an error instead of trusting cached identity', async () => {
  globalThis.fetch = async () => json({ error: 'Unavailable' }, 500);
  await mount();
  assert.ok(document.querySelector('[role="alert"]')?.textContent?.includes('restore your session'));
  assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
});

test('failed backend logout keeps authenticated UI and offers retry', async () => {
  globalThis.fetch = async (path) => {
    if (path === '/api/auth/session') return json({ user, csrfToken: 'session-proof' });
    if (path === '/api/favorites') return json({ favorites: [] });
    if (path === '/api/auth/csrf') return json({ csrfToken: 'logout-proof' });
    return json({ error: 'Unavailable' }, 500);
  };
  await mount();
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Account menu for Google User"]')!.click());
  await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Log out')!.click(); });
  assert.ok(document.querySelector('[aria-label="Account menu for Google User"]'));
  assert.ok(document.querySelector('[role="alert"]')?.textContent?.includes('log out'));
});

test('protected API 401 clears the restored identity', async () => {
  globalThis.fetch = async (path) => path === '/api/auth/session'
    ? json({ user, csrfToken: 'session-proof' }) : json({ error: 'Unauthorized' }, 401);
  await mount();
  assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
  assert.ok(document.body.textContent?.includes('Register'));
});

for (const action of ['login', 'invalidate'] as const) {
  test(`late session bootstrap cannot overwrite a newer ${action}`, async () => {
    let resolveSession!: (value: Response) => void;
    const pending = new Promise<Response>((resolve) => { resolveSession = resolve; });
    const newerUser = { ...user, id: 52, username: 'New Login', role: 'user' as const };
    function ChangeSession() {
      const { login, invalidateSession } = useAuth();
      return createElement('button', { onClick: () => action === 'login' ? login(newerUser) : invalidateSession() }, 'Change session');
    }
    globalThis.fetch = async (path) => path === '/api/auth/session'
      ? (await pending).clone() : json({ favorites: [] });
    await mount(createElement(ChangeSession));
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Change session')!.click(); });
    await act(async () => { resolveSession(json({ user, csrfToken: 'old-session-proof' })); await pending; });
    assert.equal(document.querySelector('[aria-label="Account menu for Google User"]'), null);
    if (action === 'login') assert.ok(document.querySelector('[aria-label="Account menu for New Login"]'));
    else assert.ok(document.body.textContent?.includes('Register'));
  });
}


test('legacy migration validates the cookie and restores only server-verified identity', async () => {
  const cachedUser = { ...user, username: 'Forged cached user', role: 'admin' };
  localStorage.setItem('vantage.auth', JSON.stringify({ token: 'old.jwt.value', user: cachedUser }));
  let exchanged = 0;
  globalThis.fetch = async (path, options) => {
    const headers = new Headers(options?.headers);
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (path === '/api/auth/session' && options?.method === 'POST') {
      assert.equal(headers.get('Authorization'), 'Bearer old.jwt.value');
      assert.equal(headers.get('X-CSRF-Token'), 'proof');
      assert.ok(localStorage.getItem('vantage.auth'));
      exchanged++;
      return json({ user: cachedUser, csrfToken: 'unused-proof' });
    }
    assert.equal(headers.get('Authorization'), null);
    if (path === '/api/auth/session') {
      assert.ok(localStorage.getItem('vantage.auth'));
      return exchanged ? json({ user, csrfToken: 'verified-proof' }) : json({ error: 'Unauthorized' }, 401);
    }
    assert.equal(path, '/api/favorites');
    return json({ favorites: [] });
  };
  await mount();
  assert.equal(exchanged, 1);
  assert.ok(document.querySelector('[aria-label="Account menu for Google User"]'));
  assert.equal(document.querySelector('[aria-label="Account menu for Forged cached user"]'), null);
  assert.equal(localStorage.getItem('vantage.auth'), null);
});

test('legacy migration preserves storage on a transient exchange failure', async () => {
  const cached = JSON.stringify({ token: 'old.jwt.value', user });
  localStorage.setItem('vantage.auth', cached);
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    return options?.method === 'POST' ? json({ error: 'Unavailable' }, 503) : json({ error: 'Unauthorized' }, 401);
  };
  await mount();
  assert.equal(localStorage.getItem('vantage.auth'), cached);
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /restore your session/);
});
