import test from 'node:test';
import assert from 'node:assert/strict';
import { dateOffset, kilograms, readBackup, sessionEntries, setWeight, validSession, weightValue } from '../public/js/journal.js';

test('pounds survive typing, duplicating a set, switching units and saving once', () => {
  const set = { input: '100,5', units: 'lb', w: kilograms('100,5', 'lb'), r: '7' };
  const draft = JSON.parse(JSON.stringify({ date: '2026-12-13', name: 'Upper', entries: [
    { ex: 'Bench', sets: [set, { ...set }] }
  ] }));
  assert.ok(validSession(draft));
  assert.equal(setWeight(set, 'lb'), '100,5');
  assert.equal(setWeight(set, 'kg'), set.w);
  for (const saved of sessionEntries(draft.entries)[0].sets) {
    assert.equal(weightValue(saved.w, 'lb'), 100.5);
    assert.deepEqual(saved, { w: 100.5 / 2.2046226218, r: 7 });
  }
});

test('historical kilograms retain precision when displayed in pounds', () => {
  const set = { w: 37.125, r: 10 };
  assert.equal(setWeight(set, 'lb'), 81.85);
  assert.deepEqual(sessionEntries([{ ex: 'Row', sets: [set] }])[0].sets, [set]);
});

test('blank rows are optional and incomplete or invalid sets prevent a partial save', () => {
  const entries = sets => sessionEntries([{ ex: 'Pull ups', sets: [{ w: '', r: '5' }, ...sets] }]);
  assert.deepEqual(entries([{ w: '', r: '' }])[0].sets, [{ w: 0, r: 5 }]);
  for (const set of [{ w: 10, r: '' }, { w: 0, r: '1.5' }, { w: -3, r: '8' }, { input: '20x', r: 5 }]) {
    assert.throws(() => entries([set]), /Pull ups/);
  }
  assert.throws(() => sessionEntries([]));
});

test('legacy backup receives defaults and malformed files cannot replace the journal', () => {
  const saved = { workouts: [], logs: [{ date: '2024-02-29', name: 'A', entries: [{ ex: 'Squat', sets: [{ w: '12', r: '5' }] }] }] };
  const result = readBackup(JSON.stringify(saved));
  assert.equal(result.settings.units, 'kg');
  assert.deepEqual(result.logs[0].entries[0].sets, [{ w: 12, r: 5 }]);
  assert.deepEqual(readBackup(JSON.stringify(result)), result);
  for (const bad of [{}, { ...saved, logs: [{}] }, { ...saved, body: [{ date: '2023-02-29', w: 50 }] },
    { ...saved, settings: { calendarPlans: { '2024-01-00': {} } } }]) {
    assert.throws(() => readBackup(JSON.stringify(bad)));
  }
});

test('comparison ranges cross leap days, calendar years and DST without a UTC shift', () => {
  assert.equal(dateOffset('2024-03-01', -1), '2024-02-29');
  assert.equal(dateOffset('2026-01-30', -30), '2025-12-31');
  assert.equal(dateOffset('2026-03-30', -1), '2026-03-29');
});
