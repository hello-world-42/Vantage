import { deferred, dom, enter, json } from '../../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AuthContext } from '../../context/AuthContext';
import { AuthModalContext } from '../../context/AuthModalContext';
import TopBar from '../TopBar';
import type { AuthUser } from '../../types';

const originalFetch = globalThis.fetch;
const user: AuthUser = { id: 7, username: 'Explorer', email: 'explorer@example.com', role: 'user', createdAt: '2026-11-20T12:00:00Z' };
let root: Root | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; globalThis.fetch = originalFetch; window.history.replaceState(null, '', '/'); });
function Account() {
  const [current, setCurrent] = useState<AuthUser | null>(user);
  return createElement(AuthContext.Provider, { value: { user: current, initializing: false, error: null, login: setCurrent, logout: async () => {}, invalidateSession: () => setCurrent(null) } },
    createElement(AuthModalContext.Provider, { value: { openAuth: () => {}, closeAuth: () => {} } }, createElement(TopBar)));
}
async function openProfile() {
  root = createRoot(document.getElementById('root')!);
  await act(async () => root!.render(createElement(Account)));
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Account menu for Explorer"]')!.click());
  const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === 'Profile');
  assert.ok(item, 'account menu exposes profile management');
  await act(async () => item.click());
}
async function field(name: string, value: string) {
  const label = [...document.querySelectorAll('label')].find((node) => node.textContent === name);
  assert.ok(label, name);
  await act(async () => enter(document.getElementById(label.htmlFor) as HTMLInputElement, value));
}
async function submit() {
  await act(async () => document.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
}

test('profile loads server identity and saves username through cookie/CSRF PUT, updating the avatar', async () => {
  let writes = 0;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return json({ csrfToken: 'profile-proof' });
    assert.equal(path, '/api/profile');
    assert.equal(options?.credentials, 'include');
    if (options?.method === 'PUT') {
      writes++;
      assert.equal(new Headers(options.headers).get('X-CSRF-Token'), 'profile-proof');
      assert.deepEqual(JSON.parse(String(options.body)), { username: 'New name' });
      return json({ user: { ...user, username: 'New name' } });
    }
    return json({ user });
  };
  await openProfile();
  assert.ok(document.querySelector('[role="dialog"][aria-label="Profile"]'));
  await field('Username', ' New name ');
  await submit();
  assert.equal(writes, 1);
  assert.ok(document.querySelector('[aria-label="Account menu for New name"]'));
  assert.match(document.querySelector('[role="status"]')?.textContent ?? '', /saved/i);
  assert.equal(document.querySelector('input[type="file"]'), null);
});

test('email/password edits send current password and server rejection remains editable', async () => {
  let writes = 0;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (options?.method === 'PUT') {
      writes++;
      assert.deepEqual(JSON.parse(String(options.body)), { email: 'new@example.com', password: 'new-secret-password', currentPassword: 'old-secret-password' });
      return json({ error: 'Current password is incorrect', details: { currentPassword: ['Current password is incorrect'] } }, 400);
    }
    return json({ user });
  };
  await openProfile();
  await field('Email', 'NEW@example.com');
  await field('New password', 'new-secret-password');
  await field('Current password', 'old-secret-password');
  await submit();
  assert.equal(writes, 1);
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /Current password/i);
  assert.equal(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled, false);
});

test('closing profile aborts an outstanding read and returns focus to account control', async () => {
  const pending = deferred<Response>();
  let signal: AbortSignal | undefined;
  globalThis.fetch = async (_path, options) => { signal = options?.signal ?? undefined; return pending.promise; };
  await openProfile();
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close profile"]')!.click());
  assert.equal(signal?.aborted, true);
  assert.equal(document.activeElement?.getAttribute('aria-label'), 'Account menu for Explorer');
  await act(async () => { pending.resolve(json({ user: { ...user, username: 'Late response' } })); await pending.promise; });
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.ok(document.querySelector('[aria-label="Account menu for Explorer"]'));
});


test('Google-only profile unlocks credentials only when confirmed by the server', async () => {
  window.history.replaceState(null, '', '/globe?profileVerify=verified');
  globalThis.fetch = async (path) => {
    assert.equal(path, '/api/profile');
    return json({ user, credentialVerification: { method: 'google', verified: false } });
  };
  root = createRoot(document.getElementById('root')!);
  await act(async () => root!.render(createElement(Account)));
  assert.ok(document.querySelector('[role="dialog"][aria-label="Profile"]'));
  assert.equal(window.location.search, '');
  assert.equal(document.querySelector<HTMLInputElement>('input[type="email"]')?.disabled, true);
  assert.equal(document.querySelector('input[autocomplete="current-password"]'), null);
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /verification has expired/);
});
