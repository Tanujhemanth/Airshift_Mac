import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requestJson } from '../dist/network.mjs';
import { placeFromPin } from '../dist/location.mjs';
import { forecastFrom } from '../dist/logic.mjs';

test('every mapped PIN resolves to valid coordinates', () => {
  const index = JSON.parse(readFileSync(
    new URL('../dist/india-pincodes.json', import.meta.url),
    'utf8'
  ));

  assert.ok(Object.keys(index).length >= 19312);

  for (const pin of Object.keys(index)) {
    const place = placeFromPin(pin, index);
    assert.ok(place, `Unresolvable PIN ${pin}`);
    assert.equal(place.pincode, pin);
    assert.equal(place.country, 'India');
  }
});

test('invalid and unmapped PIN codes are rejected', () => {
  for (const pin of ['', '000000', '12345', 'abcdef', '999999']) {
    assert.equal(placeFromPin(pin, {}), null);
  }

  assert.equal(
    placeFromPin('520012', {
      '520012': ['Test', '', '', null, 80]
    }),
    null
  );
});

test('network helper preserves URL parameters', async () => {
  const result = await requestJson(
    'https://example.test/forecast?existing=yes',
    { timezone: 'Asia/Kolkata' },
    undefined,
    {
      fetchImpl: async url => {
        assert.equal(url.searchParams.get('existing'), 'yes');
        assert.equal(url.searchParams.get('timezone'), 'Asia/Kolkata');

        return {
          ok: true,
          json: async () => ({ verified: true })
        };
      }
    }
  );

  assert.deepEqual(result, { verified: true });
});

test('network helper rejects HTTP errors', async () => {
  await assert.rejects(
    requestJson('https://example.test', {}, undefined, {
      fetchImpl: async () => ({ ok: false, status: 503 })
    }),
    /HTTP 503/
  );
});

test('network helper rejects malformed JSON', async () => {
  await assert.rejects(
    requestJson('https://example.test', {}, undefined, {
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('Invalid JSON');
        }
      })
    }),
    SyntaxError
  );
});

test('network helper respects cancellation', async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    requestJson('https://example.test', {}, controller.signal, {
      fetchImpl: async () => {
        assert.fail('Cancelled request must not start');
      }
    }),
    { name: 'AbortError' }
  );
});

test('network helper enforces request timeout', async () => {
  await assert.rejects(
    requestJson('https://example.test', {}, undefined, {
      timeoutMs: 10,
      fetchImpl: async (_url, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(signal.reason),
            { once: true }
          );
        })
    }),
    { name: 'TimeoutError' }
  );
});

test('incomplete forecast responses fail safely', () => {
  for (const response of [null, {}, { hourly: {} }]) {
    assert.throws(
      () => forecastFrom(response),
      /incomplete forecast/
    );
  }
});
