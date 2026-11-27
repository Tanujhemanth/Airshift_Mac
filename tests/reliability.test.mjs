import test from 'node:test';
import assert from 'node:assert/strict';
import { requestJson } from '../src/network.mjs';
import { placeFromPin } from '../src/location.mjs';
import { findLowerExposureTime } from '../src/logic.mjs';

test('an already cancelled request never calls the provider', async () => {
  const controller = new AbortController();
  controller.abort(new Error('Selection changed'));
  let called = false;
  await assert.rejects(
    requestJson('https://example.com', {}, controller.signal, {
      fetchImpl() {
        called = true;
      },
    }),
    /Selection changed/
  );
  assert.equal(called, false);
});

test('invalid coordinates are rejected even when postal code exists', () => {
  const pin = '520012';
  for (const coords of [
    [NaN, 80],
    [16, Infinity],
    [0, 80],
    [16, 100],
  ]) {
    assert.equal(placeFromPin(pin, { [pin]: ['Test', 'Test', 'Test', ...coords] }), null);
  }
});

test('finder rejects invalid duration rather than ranking fabricated data', () => {
  const hours = [{ time: 3600, aqi: 80, pm25: 30 }];
  for (const minutes of [0, 121, 2.5, NaN]) {
    assert.deepEqual(findLowerExposureTime({ hours, earliestStart: 3600, backBy: 7200, minutes }), {
      status: 'invalid',
      best: null,
    });
  }
});

test('finder without usual outing preserves unavailable comparison metadata', () => {
  const hours = [{ time: 3600, aqi: 80, pm25: 30 }];
  const result = findLowerExposureTime({ hours, earliestStart: 3600, backBy: 7200, minutes: 30 });
  assert.equal(result.status, 'ok');
  assert.equal(result.best.pm25Minutes, 900);
  assert.equal(result.usualTime, null);
  assert.equal(result.usualMinutes, null);
  assert.equal(result.matchesUsualPlan, false);
  assert.equal(result.timeChanged, false);
});
