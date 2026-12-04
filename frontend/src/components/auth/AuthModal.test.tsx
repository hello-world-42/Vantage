import { deferred, dom, enter, json } from '../../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AuthContext } from '../../context/AuthContext';
import AuthModal from './AuthModal';

const originalFetch = globalThis.fetch;
let root: Root | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; globalThis.fetch = originalFetch; });

for (const action of ['close', 'switch tabs'] as const) {
  test(`a late login response cannot authenticate after ${action}`, async () => {
    const pending = deferred<Response>();
    let logins = 0, closes = 0;
    let signal: AbortSignal | undefined;
    globalThis.fetch = async (path, options) => {
      if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
      assert.equal(path, '/api/auth/login');
      signal = options?.signal ?? undefined;
      return pending.promise;
    };
    root = createRoot(document.getElementById('root')!);
    await act(async () => root!.render(createElement(AuthContext.Provider, { value: {
      user: null, initializing: false, updateUser: () => {}, login: () => logins++, logout: async () => {}, invalidateSession: () => {},
    } }, createElement(AuthModal, { initialMode: 'login', onClose: () => closes++ }))));
    await act(async () => {
      enter(document.querySelector<HTMLInputElement>('input[type="email"]')!, 'user@example.com');
      enter(document.querySelector<HTMLInputElement>('input[type="password"]')!, 'password-for-test');
    });
    await act(async () => document.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
    if (action === 'close') { await act(async () => root!.unmount()); root = undefined; }
    else await act(async () => document.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="false"]')!.click());
    assert.equal(signal?.aborted, true);
    await act(async () => { pending.resolve(json({ user: { id: 7, username: 'Late login' }, csrfToken: 'session-proof' })); await pending.promise; });
    assert.equal(logins, 0);
    assert.equal(closes, 0);
  });
}
