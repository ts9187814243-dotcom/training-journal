import test from 'node:test';
import assert from 'node:assert/strict';
import { dropIndex, movedBeforeHold } from '../public/js/reorder.js';
import { planFromLog } from '../public/js/journal.js';

test('swiping before the 700 ms hold cancels even with delayed event delivery', () => {
  for (const pointerType of ['touch', 'mouse', 'pen']) {
    const start = { pointerType, clientX: 120, clientY: 210, timeStamp: 75 };
    const swipe = { clientX: 120, clientY: 310, timeStamp: 774 };
    assert.ok(movedBeforeHold(start, swipe, false));
    assert.ok(movedBeforeHold(start, swipe, true));
    assert.equal(movedBeforeHold(start, { ...swipe, timeStamp: 775 }, true), false);
    assert.ok(movedBeforeHold(start, { ...swipe, timeStamp: 790 }, false));
  }
});

test('small finger movements are tolerated while sideways swipes cancel the hold', () => {
  const start = { pointerType: 'touch', clientX: 100, clientY: 200, timeStamp: 0 };
  const jitter = { clientX: 106, clientY: 205, timeStamp: 400 };
  assert.equal(movedBeforeHold(start, jitter, false), false);
  assert.ok(movedBeforeHold({ ...start, pointerType: 'mouse' }, jitter, false));
  assert.ok(movedBeforeHold(start, { ...jitter, clientX: 120 }, false));
});

test('a card moves past neighbours in either direction and stays within the list', () => {
  const bounds = [0, 110, 220, 330].map(top => ({ top, bottom: top + 100, height: 100 }));
  assert.equal(dropIndex(bounds, 1, 0), 1);
  assert.equal(dropIndex(bounds, 1, 59), 1);
  assert.equal(dropIndex(bounds, 1, 60), 2);
  assert.equal(dropIndex(bounds, 1, -60), 0);
  assert.equal(dropIndex(bounds, 2, -500), 0);
  assert.equal(dropIndex(bounds, 0, 500), 3);
});

test('a long exercise with many sets can be targeted by dragging to its header', () => {
  const bounds = [
    { top: 0, bottom: 300, height: 300 },
    { top: 310, bottom: 1310, height: 1000 },
    { top: 1320, bottom: 1620, height: 300 }
  ];
  assert.equal(dropIndex(bounds, 0, 310), 1);
  assert.equal(dropIndex(bounds, 2, -310), 1);
  assert.equal(dropIndex(bounds, 0, 1320), 2);
});

test('a plan based on history is independent of the log and preserves weights and bodyweight reps', () => {
  const log = {
    id: 'existing', name: 'Upper', note: 'Private', durationSeconds: 100,
    entries: [
      { ex: 'Bench', feeling: 'normal', sets: [{ w: 42.125, r: 12, done: true }] },
      { ex: 'Dips', sets: [{ w: 0, r: 8 }] },
      { ex: 'Bench', sets: [{ w: 50, r: 5 }] }
    ]
  };
  const draft = planFromLog(log);
  assert.deepEqual(draft, {
    name: 'Upper', ex: ['Bench', 'Dips'],
    prescriptions: { Bench: [{ w: 42.125, r: 12 }, { w: 50, r: 5 }], Dips: [{ w: 0, r: 8 }] }
  });
  draft.prescriptions.Bench[0].w = 1;
  draft.ex.reverse();
  assert.equal(log.entries[0].sets[0].w, 42.125);
  assert.equal(log.entries[0].ex, 'Bench');
});
