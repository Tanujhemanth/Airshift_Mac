import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSharePlan } from '../src/share-plan.mjs';

const plan = {
  activity: 'School pickup',
  household: 'General household',
  usual: '3 PM',
  alternative: '3 PM',
  usualMinutes: 30,
  alternativeMinutes: 10,
  usualPeakAqi: 80,
  alternativePeakAqi: 80,
  comparison: 'Same peak US AQI.',
  impact: 'About 67% lower estimated exposure.',
  attribution: 'Outdoor duration changed.',
};

test('shared plan retains forecast labels and comparison', () => {
  const result = formatSharePlan('Vijayawada', plan, [
    {
      name: 'Travel',
      action: 'Avoid idling.',
      impact: 'Reduces unnecessary emissions.',
    },
  ]);

  assert.match(result, /Vijayawada/);
  assert.match(result, /30 min outside/);
  assert.match(result, /10 min outside/);
  assert.match(result, /peak US AQI 80/);
  assert.match(result, /67% lower/);
  assert.match(result, /Avoid idling/);
  assert.match(result, /Open-Meteo/);
});

test('shared plan handles an unavailable usual forecast', () => {
  const result = formatSharePlan(
    'Vijayawada',
    {
      ...plan,
      usualPeakAqi: null,
    },
    []
  );

  assert.match(result, /beyond available forecast/);
  assert.doesNotMatch(result, /AQI null/);
});

test('shared plan retains optimized outing details', () => {
  const result = formatSharePlan(
    'Vijayawada',
    {
      ...plan,
      finder: {
        earliestStart: '1 PM',
        backBy: '5 PM',
        chosenStart: '2 PM',
        chosenEnd: '2:30 PM',
        durationMinutes: 30,
        peakAqi: 60,
        pm25Minutes: 600,
        reason: 'Lowest estimated exposure in the window.',
      },
    },
    []
  );

  assert.match(result, /Availability window/);
  assert.match(result, /2 PM/);
  assert.match(result, /600/);
  assert.match(result, /Lowest estimated exposure/);
});
