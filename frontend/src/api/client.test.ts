import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { login, register, deleteFavorite, ApiError } from './client';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('password login and registration use cookies and CSRF rather than a browser JWT', async () => {
  const calls: string[] = [];
  globalThis.fetch = async (path, options) => {
    calls.push(String(path));
    assert.equal(options?.credentials, 'same-origin');
    const headers = new Headers(options?.headers);
    assert.equal(headers.has('Authorization'), false);
    if (path === '/api/auth/csrf') return json({ csrfToken: 'guest-proof' });
    assert.equal(options?.method, 'POST');
    assert.equal(headers.get('X-Auth-Mode'), 'cookie');
    assert.equal(headers.get('X-CSRF-Token'), 'guest-proof');
    assert.equal(JSON.parse(String(options?.body)).email, 'user@example.com');
    return json({ user: { id: 51 }, csrfToken: 'session-proof' });
  };
  await register('User', 'user@example.com', 'test-password');
  const session = await login('user@example.com', 'test-password');
  assert.equal(session.user.id, 51);
  assert.deepEqual(calls, ['/api/auth/csrf', '/api/auth/register', '/api/auth/csrf', '/api/auth/login']);
});

test('cookie-protected favorite deletion obtains a fresh session-bound CSRF proof', async () => {
  globalThis.fetch = async (path, options) => {
    assert.equal(options?.credentials, 'same-origin');
    if (path === '/api/auth/csrf') return json({ csrfToken: 'current-session-proof' });
    assert.equal(path, '/api/favorites/7');
    assert.equal(options?.method, 'DELETE');
    assert.equal(new Headers(options?.headers).get('X-CSRF-Token'), 'current-session-proof');
    return new Response(null, { status: 204 });
  };
  await deleteFavorite(7);
});

test('CSRF bootstrap failure prevents an unprotected mutation', async () => {
  globalThis.fetch = async (path) => {
    assert.equal(path, '/api/auth/csrf');
    return json({ error: 'Unavailable' }, 503);
  };
  await assert.rejects(deleteFavorite(7), (error) => error instanceof ApiError && error.status === 503);
});
