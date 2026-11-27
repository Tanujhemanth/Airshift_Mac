import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compare,
  categoryOf,
  crossesMidnight,
  explainFinderResult,
  exposureAttribution,
  exposureImpact,
  findLowerExposureTime,
  forecastFrom,
  recommendations,
} from '../src/logic.mjs';
import { locate, locationPicker, placeFromPosition, places } from '../src/location.mjs';
import { evidenceFor, focusPassages, supportedPassage } from '../src/plan-answer.mjs';

test('device coordinates are rounded before use, including valid zero coordinates', () => {
  const fix = placeFromPosition(places.Vijayawada);
  assert.deepEqual([fix.latitude, fix.longitude], [16.5, 80.6]);
  assert.equal(fix.name, 'Near Vijayawada');
  assert.equal(placeFromPosition({ latitude: 0, longitude: 0 }).name, 'Your area');
  assert.throws(() => placeFromPosition({ latitude: null, longitude: 0 }));
  assert.throws(() => placeFromPosition({ latitude: 0, longitude: 200 }));
});
test('device location requests are one-shot and pass the returned fix to the forecast', async () => {
  let options;
  const api = {
    getCurrentPosition(success, failure, received) {
      options = received;
      success({ coords: places.Delhi });
    },
  };
  const place = await locate(api);
  assert.equal(place.latitude, 28.7);
  assert.equal(place.longitude, 77.2);
  assert.equal(options.enableHighAccuracy, false);
  assert.ok(options.timeout > 0);
});
test('denied, unavailable, timed out and unsupported location paths leave city search available', async () => {
  for (const code of [1, 2, 3]) {
    await assert.rejects(
      locate({
        getCurrentPosition(ok, fail) {
          fail({ code });
        },
      }),
      /search for a city/i
    );
  }
  await assert.rejects(locate(null), /Search for a city/);
});
test('a delayed device callback cannot replace a newer manual selection', async () => {
  let done;
  const selections = [];
  const picker = locationPicker({
    request: () =>
      new Promise((resolve) => {
        done = resolve;
      }),
    onPlace: (place) => selections.push(place),
    onStatus() {},
  });
  const pending = picker.useDevice();
  picker.cancel();
  done(placeFromPosition(places.Delhi));
  await pending;
  assert.deepEqual(selections, []);
});

// Three consecutive hourly model outputs retrieved for Delhi from Open-Meteo/CAMS
// on 25 November 2026. The final PM value is deliberately missing to exercise
// the missing-data path. These test inputs are excluded from the deployed app.
const first = Date.parse('2026-11-25T20:00:00+05:30') / 1000;
const sample = {
  current: { time: first + 1800 },
  timezone: 'Asia/Kolkata',
  hourly: { time: [first, first + 3600, first + 7200], us_aqi: [184, 185, 186], pm2_5: [134.1, 137.4, null] },
};
test('local half-hour time zones retain full upcoming hours and exclude expired forecasts', () => {
  const { hours } = forecastFrom(sample, first + 2700);
  assert.equal(hours[0].time, first + 3600);
  assert.equal(hours.length, 2);
  assert.throws(() => forecastFrom(sample, first + 4 * 3600), /no upcoming/);
});
test('duration is minute-weighted, missing data is preserved and incomplete windows are rejected', () => {
  const rows = sample.hourly.time.map((time, i) => ({
    time,
    aqi: sample.hourly.us_aqi[i],
    pm25: sample.hourly.pm2_5[i],
  }));
  assert.deepEqual(compare(rows, first, 90), { aqi: 185, pm25Minutes: 134.1 * 60 + 137.4 * 30 });
  assert.equal(compare(rows, first + 3600, 90).pm25Minutes, null);
  assert.equal(compare(rows, first + 7200, 61), null);
  for (const duration of [0, -1, 1.5, 121, NaN]) assert.equal(compare(rows, first, duration), null);
});
test('fixed-time percentage comparisons correctly handle identical values, zero and missing PM2.5', () => {
  assert.match(exposureImpact(134.1 * 30, 134.1 * 10), /67% lower/);
  assert.match(exposureImpact(0, 0), /same/);
  assert.match(exposureImpact(0, 1), /higher/);
  assert.match(exposureImpact(null, 0), /missing/);
});
test('advice changes with the equipment, activity, vulnerability, pollution and travel mode', () => {
  const opts = { activity: 'community', sensitive: true, aqi: 151, transport: 'car', indoor: 'basic' };
  const base = recommendations(opts);
  assert.match(base[0].action, /venue/);
  assert.match(base[1].action, /incense/);
  assert.match(base[2].action, /parked engine/);
  const alt = recommendations({ ...opts, indoor: 'hepa', transport: 'active' });
  assert.match(alt[1].action, /HEPA/);
  assert.match(alt[2].action, /outdoor exertion/);
  assert.match(recommendations({ ...opts, aqi: 301 })[0].action, /avoid outdoor exertion/);
  assert.equal(categoryOf(300)[1], 'Very unhealthy');
  assert.equal(categoryOf(301)[1], 'Hazardous');
});
test('the language-model answer is grounded against the active plan', () => {
  const plan = {
    usual: '4 pm',
    alternative: '4 pm',
    usualMinutes: 30,
    alternativeMinutes: 10,
    comparison: 'Both outings have the same forecast peak AQI.',
    impact: 'A shorter outdoor wait reduces estimated exposure.',
  };
  const actions = recommendations({
    activity: 'school',
    sensitive: true,
    aqi: 184,
    transport: 'car',
    indoor: 'hepa',
    fixed: true,
  });
  const facts = evidenceFor({ place: 'Delhi', plan, actions });
  assert.match(facts.timing, /Delhi/);
  assert.equal(supportedPassage('Keep the filter maintained.', facts), facts.home);
  assert.equal(supportedPassage('Guaranteed zero pollution', facts), null);
});

test('specific indoor questions cannot select a travel passage', () => {
  const facts = {
    home: 'Use the HEPA cleaner.',
    travel: 'Use transit.',
    routine: 'Wait indoors.',
    timing: 'Compare minutes.',
  };
  assert.deepEqual(Object.keys(focusPassages('How should I use my HEPA air cleaner at home?', facts)), ['home']);
  assert.deepEqual(Object.keys(focusPassages('How does a shorter wait change my exposure in minutes?', facts)), [
    'timing',
  ]);
  assert.deepEqual(Object.keys(focusPassages('Can I combine car trips to cut emissions?', facts)), ['travel']);
});

const istTime = (stamp, tz = 'Asia/Kolkata') =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(stamp * 1000);

test('90-minute outing ranks by total PM2.5 across both hours when second hour changes ranking', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  // 16:00 has the lowest first hour (20) but 17:00 spikes (140): 20*60 + 140*30 = 5400.
  // 18:00 + 19:00 stays moderate (35, 35): 35*60 + 35*30 = 3150.
  const hours = [
    { time: base, aqi: 68, pm25: 20 },
    { time: base + 3600, aqi: 195, pm25: 140 },
    { time: base + 2 * 3600, aqi: 99, pm25: 35 },
    { time: base + 3 * 3600, aqi: 99, pm25: 35 },
  ];
  const result = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 4 * 3600,
    minutes: 90,
    usualTime: base,
    usualMinutes: 90,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.best.time, base + 2 * 3600);
  assert.equal(result.best.pm25Minutes, 35 * 60 + 35 * 30);
  assert.equal(result.best.aqi, 99);
  assert.equal(result.secondHourChangedRanking, true);

  const note = explainFinderResult(result, { formatTime: (t) => istTime(t) });
  assert.match(note.reason, /first-hour PM2\.5/i);
  assert.match(note.reason, /regional forecast estimates/i);
});

test('exact end boundary is accepted and one second past deadline is excluded', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  const hours = [
    { time: base, aqi: 120, pm25: 45 },
    { time: base + 3600, aqi: 90, pm25: 30 },
    { time: base + 2 * 3600, aqi: 60, pm25: 15 },
  ];
  // 90-minute outing starting at 17:00 ends at 18:30 (base + 9000)
  const exact = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 9000,
    minutes: 90,
  });
  assert.equal(exact.status, 'ok');
  assert.equal(exact.best.time, base + 3600);
  assert.equal(exact.best.end, base + 9000);

  // One second earlier deadline (18:29:59) rejects 17:00 start, leaving only 16:00
  const tighter = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 8999,
    minutes: 90,
  });
  assert.equal(tighter.status, 'ok');
  assert.equal(tighter.best.time, base);
});

test('midnight crossing is detected and formatted with tomorrow date in location timezone', () => {
  const base = Date.parse('2026-11-27T22:00:00+05:30') / 1000;
  const hours = [
    { time: base, aqi: 150, pm25: 60 },
    { time: base + 3600, aqi: 140, pm25: 50 },
    { time: base + 2 * 3600, aqi: 105, pm25: 37 },
    { time: base + 3 * 3600, aqi: 90, pm25: 30 },
  ];
  assert.equal(crossesMidnight(hours, 'Asia/Kolkata'), true);
  assert.equal(crossesMidnight(hours.slice(0, 2), 'Asia/Kolkata'), false);

  const result = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 4 * 3600,
    minutes: 90,
    usualTime: base,
    usualMinutes: 90,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.best.time, base + 2 * 3600);
  const formatted = istTime(result.best.time, 'Asia/Kolkata');
  assert.match(formatted, /28 Nov/);
});

test('ties break by lower peak US AQI then earlier start, and matching usual plan is reported honestly', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  // 16:00 (90m) => 40*60 + 40*30 = 3600, peak AQI 160
  // 18:00 (90m) => 40*60 + 40*30 = 3600, peak AQI 115 (wins on lower AQI)
  const aqiTieHours = [
    { time: base, aqi: 120, pm25: 40 },
    { time: base + 3600, aqi: 160, pm25: 40 },
    { time: base + 2 * 3600, aqi: 110, pm25: 40 },
    { time: base + 3 * 3600, aqi: 115, pm25: 40 },
  ];
  const aqiTie = findLowerExposureTime({
    hours: aqiTieHours,
    earliestStart: base,
    backBy: base + 4 * 3600,
    minutes: 90,
  });
  assert.equal(aqiTie.status, 'ok');
  assert.equal(aqiTie.best.time, base + 2 * 3600);
  assert.equal(aqiTie.aqiTieBroken, true);
  assert.equal(aqiTie.tiedOnExposure.length, 2); // 16:00 and 17:00 also have 3600 with peak AQI 160
  assert.match(explainFinderResult(aqiTie, { formatTime: (t) => istTime(t) }).reason, /lower peak US AQI/i);

  // Identical PM2.5 and peak AQI at 16:00 and 18:00 => earlier start (16:00) wins, matching usual plan
  const fullTieHours = [
    { time: base, aqi: 115, pm25: 40 },
    { time: base + 3600, aqi: 115, pm25: 40 },
    { time: base + 2 * 3600, aqi: 115, pm25: 40 },
    { time: base + 3 * 3600, aqi: 115, pm25: 40 },
  ];
  const fullTie = findLowerExposureTime({
    hours: fullTieHours,
    earliestStart: base,
    backBy: base + 4 * 3600,
    minutes: 90,
    usualTime: base,
    usualMinutes: 90,
  });
  assert.equal(fullTie.status, 'ok');
  assert.equal(fullTie.best.time, base);
  assert.equal(fullTie.tiedOnBoth.length, 2); // 17:00 and 18:00 also tie
  assert.equal(fullTie.matchesUsualPlan, true);
  const fullTieNote = explainFinderResult(fullTie, { formatTime: (t) => istTime(t) });
  assert.match(fullTieNote.headline, /matches your usual plan/i);
  assert.match(fullTieNote.reason, /earlier start was chosen/i);
});

test('combined timing and duration change attributes difference and severe smog keeps guidance', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  const hours = [
    { time: base, aqi: 340, pm25: 290 },
    { time: base + 3600, aqi: 330, pm25: 280 },
    { time: base + 2 * 3600, aqi: 310, pm25: 250 },
  ];
  const result = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 3 * 3600,
    minutes: 60,
    usualTime: base,
    usualMinutes: 90,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.best.time, base + 2 * 3600);
  assert.equal(result.timeChanged, true);
  assert.equal(result.durationChanged, true);

  const note = explainFinderResult(result, { formatTime: (t) => istTime(t), aqiThreshold: 100 });
  assert.match(note.comparison, /combined choices/i);
  assert.match(note.reason, /hazardous/i);
  assert.match(note.reason, /move activities indoors|reschedule/i);

  const severeActions = recommendations({
    activity: 'errands',
    sensitive: false,
    aqi: result.best.aqi,
    transport: 'car',
    indoor: 'basic',
  });
  assert.match(severeActions[0].action, /Move group activities indoors or postpone/i);

  const plan = {
    usual: istTime(base),
    alternative: istTime(result.best.time),
    usualMinutes: 90,
    alternativeMinutes: 60,
    comparison: note.comparison,
    impact: exposureImpact(result.usual.pm25Minutes, result.best.pm25Minutes),
    attribution: exposureAttribution({ usualTime: base, usualMinutes: 90, altTime: result.best.time, altMinutes: 60 }),
    finder: {
      earliestStart: istTime(base),
      backBy: istTime(base + 3 * 3600),
      chosenStart: istTime(result.best.time),
      chosenEnd: istTime(result.best.end),
      durationMinutes: 60,
      peakAqi: 310,
      pm25Minutes: 15000,
      comparisonWithUsual: note.comparison,
      reason: note.reason,
    },
  };
  const facts = evidenceFor({ place: 'Delhi, India', plan, actions: severeActions });
  assert.match(facts.timing, /combined choices/i);
  assert.match(facts.timing, /15000/);
});

test('expired hours are skipped and all-expired windows report no feasible start', () => {
  const base = Date.parse('2026-11-27T14:00:00+05:30') / 1000;
  const hours = [
    { time: base, aqi: 30, pm25: 5 },
    { time: base + 3600, aqi: 120, pm25: 45 },
    { time: base + 2 * 3600, aqi: 100, pm25: 35 },
  ];
  const now = base + 1800; // 14:30 — 14:00 is expired
  const result = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 3 * 3600,
    minutes: 60,
    now,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.best.time, base + 2 * 3600);

  const expiredOnly = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 3600,
    minutes: 60,
    now,
  });
  assert.equal(expiredOnly.status, 'no-feasible-start');
  assert.equal(expiredOnly.expiredOnly, true);
});

test('gaps and missing PM2.5 are skipped, and all-missing PM2.5 explains error while preserving manual AQI comparison', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  // Gap at 17:00 breaks 16:00 for 90m; 18:00 has null pm25; 19:00+20:00 is complete.
  const partialHours = [
    { time: base, aqi: 50, pm25: 10 },
    { time: base + 2 * 3600, aqi: 80, pm25: null },
    { time: base + 3 * 3600, aqi: 110, pm25: 38 },
    { time: base + 4 * 3600, aqi: 115, pm25: 40 },
  ];
  const partial = findLowerExposureTime({
    hours: partialHours,
    earliestStart: base,
    backBy: base + 5 * 3600,
    minutes: 90,
  });
  assert.equal(partial.status, 'ok');
  assert.equal(partial.best.time, base + 3 * 3600);
  assert.equal(partial.skippedCount, 2);

  // All starts in window missing PM2.5 while US AQI remains valid
  const missingPmHours = [
    { time: base, aqi: 140, pm25: null },
    { time: base + 3600, aqi: 120, pm25: null },
  ];
  const missingResult = findLowerExposureTime({
    hours: missingPmHours,
    earliestStart: base,
    backBy: base + 2 * 3600,
    minutes: 60,
  });
  assert.equal(missingResult.status, 'incomplete-data');
  assert.equal(missingResult.best, null);
  assert.equal(missingResult.missingPm25Count, 2);
  const note = explainFinderResult(missingResult);
  assert.match(note.headline, /cannot be determined/i);
  assert.match(note.reason, /manual US AQI comparison/i);
  // Manual AQI comparison still works when PM2.5 is missing
  assert.deepEqual(compare(missingPmHours, base, 60), { aqi: 140, pm25Minutes: null });
  assert.deepEqual(compare(missingPmHours, base + 3600, 60), { aqi: 120, pm25Minutes: null });
});

test('no feasible start is reported when availability window is narrower than outing duration', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  const hours = [
    { time: base, aqi: 100, pm25: 35 },
    { time: base + 3600, aqi: 110, pm25: 40 },
  ];
  const tooNarrow = findLowerExposureTime({
    hours,
    earliestStart: base,
    backBy: base + 3600,
    minutes: 90,
  });
  assert.equal(tooNarrow.status, 'no-feasible-start');
  assert.equal(tooNarrow.expiredOnly, false);
  const note = explainFinderResult(tooNarrow);
  assert.match(note.headline, /No feasible start/i);
});

test('fixed school pickup still compares 30 vs 10 minutes at same time with duration attribution', () => {
  const base = Date.parse('2026-11-27T16:00:00+05:30') / 1000;
  const hours = [{ time: base, aqi: 165, pm25: 81.3 }];
  const usual = compare(hours, base, 30);
  const shorter = compare(hours, base, 10);
  assert.equal(usual.aqi, 165);
  assert.equal(shorter.aqi, 165);
  assert.match(exposureImpact(usual.pm25Minutes, shorter.pm25Minutes), /67% lower/);
  assert.match(
    exposureAttribution({ usualTime: base, usualMinutes: 30, altTime: base, altMinutes: 10 }),
    /same start time/i
  );
  const advice = recommendations({
    activity: 'school',
    sensitive: true,
    aqi: 165,
    transport: 'car',
    indoor: 'basic',
    fixed: true,
  });
  assert.equal(advice[0].name, 'Wait indoors for pickup');
});

import { instantAnswer } from '../src/plan-answer.mjs';

test('instant assistant selects relevant grounded facts', () => {
  const facts = {
    timing: 'The alternative has higher exposure.',
    routine: 'Reduce outdoor activity.',
    home: 'Use a suitable particle filter.',
    travel: 'Avoid unnecessary vehicle idling.',
  };

  assert.match(instantAnswer('Which filter should I use?', facts), /particle filter/);

  assert.match(instantAnswer('Compare exposure', facts), /higher exposure/);

  assert.match(instantAnswer('What about vehicle idling?', facts), /vehicle idling/);

  assert.doesNotMatch(instantAnswer('Which filter should I use?', facts), /vehicle idling/);
});

import { placeFromPin } from '../src/location.mjs';
import { readFileSync as readPinFile } from 'node:fs';

test('national PIN-code directory resolves real postal areas', () => {
  const index = JSON.parse(readPinFile(new URL('../public/india-pincodes.json', import.meta.url), 'utf8'));

  assert.ok(Object.keys(index).length >= 18000);

  for (const pin of ['520012', '520001', '110001', '400001', '500001', '560001', '600001', '700001', '744101']) {
    const place = placeFromPin(pin, index);

    assert.ok(place, 'Missing PIN: ' + pin);
    assert.equal(place.country, 'India');
    assert.equal(place.pincode, pin);
    assert.ok(Number.isFinite(place.latitude));
    assert.ok(Number.isFinite(place.longitude));
  }

  assert.equal(placeFromPin('000000', index), null);
  assert.equal(placeFromPin('12345', index), null);
  assert.equal(placeFromPin('abcdef', index), null);
  assert.equal(placeFromPin('520012', {}), null);
});
