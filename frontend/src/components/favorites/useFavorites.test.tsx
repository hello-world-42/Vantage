import { deferred, json } from '../../testUtils';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useFavorites } from './useFavorites';

const originalFetch = globalThis.fetch;
let root: Root | undefined;
let state: ReturnType<typeof useFavorites>;
const unauthorized = () => {};
function Probe({ id, onUnauthorized = unauthorized }: { id: number | null; onUnauthorized?: () => void }) {
  state = useFavorites(id, onUnauthorized);
  return createElement('output', null, state.favorites.map((f) => f.label).join(', '));
}
async function render(id: number | null, onUnauthorized = unauthorized) {
  root ??= createRoot(document.getElementById('root')!);
  await act(async () => root!.render(createElement(Probe, { id, onUnauthorized })));
}
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; globalThis.fetch = originalFetch; });

test('an aborted saved-locations response cannot restore the previous account after switching users', async () => {
  const old = deferred<Response>();
  let calls = 0;
  globalThis.fetch = async () => ++calls === 1 ? old.promise : json({ favorites: [] });
  await render(7);
  await render(8);
  await act(async () => { old.resolve(json({ favorites: [{ id: 1, label: 'Private place from previous account' }] })); await old.promise; });
  assert.equal(document.querySelector('output')?.textContent, '');
  assert.equal(state.status, 'ready');
});

test('old DELETE 401 cannot invalidate a newer login for the same account or clear its pending removal', async () => {
  const old = deferred<Response>(), current = deferred<Response>();
  let deletes = 0, invalidations = 0;
  const invalidate = () => invalidations++;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (options?.method === 'DELETE') return ++deletes === 1 ? old.promise : current.promise;
    return json({ favorites: [{ id: 1, label: 'London' }] });
  };
  await render(7, invalidate);
  await act(async () => { void state.remove(1); });
  await render(null, invalidate);
  await render(7, invalidate);
  await act(async () => { void state.remove(1); });
  assert.equal(deletes, 2, 'new session can issue its own removal');
  await act(async () => { old.resolve(json({ error: 'Unauthorized' }, 401)); await old.promise; });
  assert.equal(invalidations, 0);
  assert.equal(state.removing.has(1), true, 'old finally cannot reset the newer pending operation');
  await act(async () => { current.resolve(new Response(null, { status: 204 })); await current.promise; });
  assert.equal(state.removing.has(1), false);
});

test('rapid duplicate removal is sent once and a failed deletion remains retryable', async () => {
  const pending = deferred<Response>();
  let deletes = 0;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return json({ csrfToken: 'proof' });
    if (options?.method === 'DELETE') { deletes++; return pending.promise; }
    return json({ favorites: [{ id: 1, label: 'London' }] });
  };
  await render(7);
  await act(async () => { void state.remove(1); void state.remove(1); });
  assert.equal(deletes, 1);
  assert.equal(state.removing.has(1), true);
  await act(async () => { pending.resolve(json({ error: 'Unavailable' }, 503)); await pending.promise; });
  assert.equal(state.removing.has(1), false);
  assert.match(state.removeError ?? '', /remove/i);
  assert.equal(document.querySelector('output')?.textContent, 'London');
});
