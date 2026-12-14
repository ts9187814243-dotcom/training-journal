import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clockText, dateOffset, elapsedMs, exerciseHistory, exerciseRest, kilograms, readBackup, sessionEntries,
  setWeight, validSession, weightValue, workoutStats
} from '../public/js/journal.js';

test('exercise history uses the workout date, excludes later same-day edits and keeps the five most recent results', () => {
  const logs = Array.from({length: 8}, (_, i) => ({
    id: i, date: '2026-12-0' + (i + 1), name: 'Day ' + i,
    entries: [{ ex: 'Bench', sets: [{ w: 50, r: i + 1 }], note: 'Seat ' + i }]
  }));
  logs[5].date = logs[6].date;
  logs[4].entries[0].ex = 'Row';
  const notes = current => exerciseHistory(logs, 'Bench', '2026-12-07', current).map(x => x.entry.note);
  assert.deepEqual(notes(), ['Seat 6','Seat 5','Seat 3','Seat 2','Seat 1']);
  assert.deepEqual(notes({ editing: true, id: 5 }), ['Seat 3','Seat 2','Seat 1','Seat 0']);
  assert.deepEqual(notes({ editing: true, id: 6 }), ['Seat 5','Seat 3','Seat 2','Seat 1','Seat 0']);
  assert.deepEqual(exerciseHistory(logs, 'Bench', '2026-11-30'), []);
});

test('exercise notes belong to saved exercises and folding belongs only to the draft', () => {
  const entries = [
    { ex: 'Row', sets: [{ r: 8, done: true }], note: '  Seat 5 ', collapsed: true },
    { ex: 'Bench', sets: [{ w: 40, r: 5 }], note: 'Skipped' },
    { ex: 'Dips', sets: [{ r: 6, done: true }], note: '   ' }
  ];
  assert.deepEqual(sessionEntries(entries, true), [
    { ex: 'Row', sets: [{ w: 0, r: 8 }], note: 'Seat 5' },
    { ex: 'Dips', sets: [{ w: 0, r: 6 }] }
  ]);
  assert.ok(entries[0].collapsed);
});

test('exercise rest can inherit the profile setting, override it or turn off', () => {
  const settings = { rest: 90, exerciseRest: { Bench: 180, Dips: 0 } };
  assert.equal(exerciseRest(settings, 'Dips'), 0);
  assert.equal(exerciseRest(settings, 'Row'), 90);
  assert.equal(exerciseRest(settings, 'toString'), 90);
  settings.rest = null;
  assert.equal(exerciseRest(settings, 'Row'), 0);
  assert.equal(exerciseRest(settings, 'Bench'), 180);
});

test('backups preserve exercise notes and rest times and reject invalid values', () => {
  const entry = { ex: 'Bench', sets: [{ w: 40, r: 7 }], note: 'Pause 1 s' };
  const settings = { exerciseRest: { Bench: 150 } };
  const restore = () => readBackup(JSON.stringify({
    workouts: [], logs: [{ date: '2026-12-07', name: 'A', entries: [entry] }], settings
  }));
  assert.deepEqual(restore().logs[0].entries[0], entry);
  assert.deepEqual(restore().settings.exerciseRest, settings.exerciseRest);
  entry.note = {};
  assert.throws(restore);
  entry.note = '';
  settings.exerciseRest.Bench = -1;
  assert.throws(restore);
});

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

test('timed totals and saved sets agree across units, bodyweight and skipped exercises', () => {
  const entries = [
    { ex: 'Bench', sets: [{ input: '100,5', units: 'lb', r: '4', done: true }, { w: 60, r: 5 }] },
    { ex: 'Row', sets: [{ w: 20, r: '' }] },
    { ex: 'Dips', sets: [{ w: '', r: '8', done: true }] }
  ];
  const kg = kilograms('100,5', 'lb');
  assert.deepEqual(workoutStats(entries, true), { total: 4, sets: 2, reps: 12, volume: kg * 4 });
  assert.deepEqual(sessionEntries(entries, true), [
    { ex: 'Bench', sets: [{ w: kg, r: 4 }] },
    { ex: 'Dips', sets: [{ w: 0, r: 8 }] }
  ]);
  assert.deepEqual(workoutStats(entries), { total: 4, sets: 3, reps: 17, volume: kg * 4 + 300 });
  assert.throws(() => sessionEntries(entries), /Row/);
});

test('timed sessions require at least one valid completed set', () => {
  const entries = [{ ex: 'Squat', sets: [{ w: 70, r: 8 }, { w: '', r: '', done: true }] }];
  assert.throws(() => sessionEntries(entries, true), /Отметь/);
  entries[0].sets[1].w = 70;
  assert.throws(() => sessionEntries(entries, true), /Squat/);
  assert.equal(workoutStats(entries, true).sets, 0);
});

test('timer excludes pauses after restoring a draft and tolerates a backwards clock change', () => {
  const timer = { elapsed: 0, since: 5000 };
  assert.equal(elapsedMs(timer, 4000), 0);
  const paused = { elapsed: elapsedMs(timer, 70000), since: null };
  const draft = { name: 'Upper', date: '2026-12-14', entries: [], timer: paused };
  const restored = JSON.parse(JSON.stringify(draft));
  assert.ok(validSession(restored));
  assert.equal(clockText(elapsedMs(restored.timer, 800000) / 1000), '01:05');
  restored.timer.since = 800000;
  assert.equal(clockText(elapsedMs(restored.timer, 4400000) / 1000), '1:01:05');
  for (const bad of [{ elapsed: -1, since: null }, { elapsed: 0 }, { elapsed: 0, since: 'today' }]) {
    assert.equal(validSession({ ...draft, timer: bad }), false);
  }
});

test('backup preserves workout duration and rejects malformed time values', () => {
  const log = { name: 'Upper', date: '2026-12-14', entries: [], durationSeconds: 3599 };
  const restore = () => readBackup(JSON.stringify({ workouts: [], logs: [log] }));
  assert.equal(clockText(restore().logs[0].durationSeconds), '59:59');
  for (const value of [-1, 0.1, '12']) {
    log.durationSeconds = value;
    assert.throws(restore);
  }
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
