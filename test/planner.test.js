import test from 'node:test';
import assert from 'node:assert/strict';
import { nextWorkout, scheduleSeries, updateUpcoming } from '../public/js/planner.js';

const legs = { id: 'legs', name: 'Ноги' };
const free = { id: null, name: 'Свободная тренировка' };

test('a weekly series crosses the year boundary and leaves existing plans intact', () => {
  const plans = { '2026-01-01': free };
  const result = scheduleSeries(plans, legs, '2025-12-25', 4);
  assert.deepEqual(result.added, ['2025-12-25', '2026-01-08', '2026-01-15']);
  assert.deepEqual(result.skipped, ['2026-01-01']);
  assert.deepEqual(result.plans['2026-01-08'], legs);
  assert.equal(result.plans['2026-01-01'], free);
  assert.deepEqual(plans, { '2026-01-01': free });
});

test('next workout skips past and completed dates, respects the workout id', () => {
  const { plans } = scheduleSeries({}, legs, '2026-03-01', 4);
  const days = new Map([['2026-03-08', { logs: [{ wid: 'other' }] }]]);
  assert.equal(nextWorkout(plans, days, '2026-03-08').date, '2026-03-08');
  days.get('2026-03-08').logs.push({ wid: 'legs' });
  assert.equal(nextWorkout(plans, days, '2026-03-08').date, '2026-03-15');
  assert.equal(nextWorkout({'2026-03-08': free}, days, '2026-03-08'), undefined);
});

test('renaming and removing a plan preserves completed and past dates', () => {
  const { plans } = scheduleSeries({}, legs, '2026-03-01', 3);
  const logs = [{ date: '2026-03-08', wid: 'legs' }];
  const renamed = updateUpcoming(plans, logs, 'legs', 'Низ', '2026-03-08');
  assert.equal(renamed['2026-03-15'].name, 'Низ');
  assert.equal(plans['2026-03-15'].name, 'Ноги');
  assert.deepEqual(updateUpcoming(renamed, logs, 'legs', null, '2026-03-08'),
    { '2026-03-01': legs, '2026-03-08': legs });
});

test('a journal entry occupies the date even without an existing calendar plan', () => {
  const occupied = new Set(['2026-03-01']);
  const result = scheduleSeries({}, free, '2026-03-01', 2, occupied);
  assert.deepEqual(result.skipped, ['2026-03-01']);
  assert.deepEqual(result.plans, { '2026-03-08': free });
});
