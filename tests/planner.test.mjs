import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePlannerInputs } from '../src/planner.mjs';

const first = 3600;
const input = {
  hours: [
    { time: first, aqi: 80, pm25: 30 },
    { time: first + 3600, aqi: 90, pm25: 40 },
  ],
  usualTime: String(first),
  altTime: String(first),
  usualMinutes: 30,
  alternativeMinutes: 10,
  inputsValid: true,
};

test('planner calculates separate fixed-time outing exposures', () => {
  const result = comparePlannerInputs(input);
  assert.equal(result.usual.pm25Minutes, 900);
  assert.equal(result.alternative.pm25Minutes, 300);
  assert.equal(result.identical, false);
});

test('planner does not calculate invalid duration inputs', () => {
  const result = comparePlannerInputs({ ...input, inputsValid: false });
  assert.equal(result.usual, null);
  assert.equal(result.alternative, null);
});

test('planner identifies unchanged outing and incomplete coverage', () => {
  assert.equal(comparePlannerInputs({ ...input, alternativeMinutes: 30 }).identical, true);
  const result = comparePlannerInputs({ ...input, altTime: String(first + 3600), alternativeMinutes: 90 });
  assert.equal(result.alternative, null);
});
