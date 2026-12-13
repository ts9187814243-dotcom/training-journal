import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarStats } from '../public/js/calendar.js';

function workout(date, w, r) {
  return { date, entries: [{ ex: 'Squat', sets: [{ w, r }] }] };
}

test('empty journal has no records, volume or streak', () => {
  const stats = calendarStats([], '2026-12', '2026-12-13', 3);
  assert.equal(stats.days.size, 0);
  assert.deepEqual(stats.totals, { workouts: 0, sets: 0, volume: 0 });
  assert.equal(stats.streak, 0);
});

test('month totals include multiple sessions per day, records compare with earlier months', () => {
  const logs = [
    workout('2027-01-02', 40, 4), workout('2026-12-30', 30, 8),
    workout('2027-01-02', 0, 10), workout('2027-01-03', 40, 5),
    workout('2027-01-03', 0, 11)
  ];
  const { totals, days } = calendarStats(logs, '2027-01', '2027-01-04', 2);
  assert.deepEqual(totals, { workouts: 4, sets: 4, volume: 360 });
  assert.equal(days.get('2027-01-02').sets, 2);
  assert.deepEqual(days.get('2027-01-02').records, [{ exercise: 'Squat', metric: 'weight', value: 40 }]);
  assert.deepEqual(days.get('2027-01-03').records, [{ exercise: 'Squat', metric: 'reps', value: 11 }]);
});

test('Monday weeks cross years and an unfinished week preserves the streak until Sunday ends', () => {
  const logs = ['2026-12-21','2026-12-27','2026-12-28','2027-01-03','2027-01-04','2027-01-10']
    .map(date => workout(date, 10, 5));
  const stats = date => calendarStats(logs, '2027-01', date, 2);
  assert.equal(stats('2027-01-04').completed, 1);
  assert.equal(stats('2027-01-04').streak, 2);
  assert.equal(stats('2027-01-10').streak, 3);
  assert.equal(stats('2027-01-18').streak, 0);
});
