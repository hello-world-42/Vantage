import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraPadding, sameCameraSelection } from './camera';

test('desktop padding reserves the card while leaving usable map space', () => {
  assert.equal(cameraPadding(true, 1440, 800).right, 436);
  assert.ok(cameraPadding(true, 300, 800).bottom < 800);
  assert.deepEqual(cameraPadding(false, 1440, 800), { top: 0, right: 0, bottom: 0, left: 0 });
});
test('mobile, breakpoint and zero-sized containers have finite bounded padding', () => {
  for (const [width, height] of [[390, 800], [767, 800], [768, 800], [0, 0], [390, 1]]) {
    const p = cameraPadding(true, width, height);
    assert.ok(Object.values(p).every(Number.isFinite));
    assert.ok(p.top + p.bottom <= Math.max(0, height - 1));
    assert.ok(p.left + p.right <= Math.max(0, width - 1));
  }
});
test('reverse-geocoded name updates do not restart a camera flight', () => {
  const point = { lat: 33.75, lng: -84.39, source: 'random' as const };
  assert.equal(sameCameraSelection(point, { ...point, name: 'Atlanta' }), true);
  assert.equal(sameCameraSelection(point, { ...point, lng: 139 }), false);
  assert.equal(sameCameraSelection(point, null), false);
  assert.equal(sameCameraSelection(null, null), true);
});
