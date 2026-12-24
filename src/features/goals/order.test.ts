import assert from 'node:assert/strict';
import {
  groupGoalsByDate,
  moveGoalByOffset,
  moveGoalToIndex,
  nextGoalPosition,
  orderIndexForDate,
  orderedIdsForDate,
  sortGoals,
} from './order';

type TestGoal = {
  id: string;
  date: string;
  position: number;
  created_at?: string;
};

const base: TestGoal[] = [
  { id: 'a2', date: '2026-12-25', position: 1, created_at: '2026-12-25T09:01:00Z' },
  { id: 'b1', date: '2026-12-24', position: 0, created_at: '2026-12-24T08:00:00Z' },
  { id: 'a1', date: '2026-12-25', position: 0, created_at: '2026-12-25T09:00:00Z' },
  { id: 'a3', date: '2026-12-25', position: 1, created_at: '2026-12-25T09:02:00Z' },
];

// Sorting & grouping: date first, then position, then created_at/id; dates never mix.
assert.deepEqual(
  sortGoals(base).map((g) => `${g.date}:${g.id}`),
  ['2026-12-24:b1', '2026-12-25:a1', '2026-12-25:a2', '2026-12-25:a3'],
);
assert.deepEqual(orderedIdsForDate(base, '2026-12-25'), ['a1', 'a2', 'a3']);
assert.deepEqual(
  groupGoalsByDate(base).map((g) => [g.date, g.goals.map((x) => x.id)]),
  [
    ['2026-12-24', ['b1']],
    ['2026-12-25', ['a1', 'a2', 'a3']],
  ],
);
assert.equal(orderIndexForDate(base, 'a3'), 2);
assert.equal(orderIndexForDate(base, 'missing'), -1);

// Next position uses max + 1 on that date only (survives gaps/deletes).
assert.equal(nextGoalPosition([], '2026-12-25'), 0);
assert.equal(nextGoalPosition(base, '2026-12-25'), 2);
assert.equal(nextGoalPosition([{ date: '2026-12-25', position: 7 }], '2026-12-25'), 8);
assert.equal(nextGoalPosition(base, '2026-12-26'), 0);

// Move within a date: reorders, compacts positions to 0..n-1, leaves other dates intact.
const movedDown = moveGoalToIndex(base, 'a1', 2);
assert.equal(movedDown.changed, true);
assert.equal(movedDown.date, '2026-12-25');
assert.deepEqual(movedDown.orderedIds, ['a2', 'a3', 'a1']);
assert.deepEqual(
  movedDown.goals.filter((g) => g.date === '2026-12-25').map((g) => [g.id, g.position]),
  [
    ['a2', 0],
    ['a3', 1],
    ['a1', 2],
  ],
);
assert.deepEqual(
  movedDown.goals.find((g) => g.id === 'b1'),
  { id: 'b1', date: '2026-12-24', position: 0, created_at: '2026-12-24T08:00:00Z' },
);

const movedUp = moveGoalToIndex(movedDown.goals, 'a1', 0);
assert.deepEqual(movedUp.orderedIds, ['a1', 'a2', 'a3']);
assert.deepEqual(
  movedUp.goals.filter((g) => g.date === '2026-12-25').map((g) => [g.id, g.position]),
  [
    ['a1', 0],
    ['a2', 1],
    ['a3', 2],
  ],
);

// Clamping & no-ops.
assert.equal(moveGoalToIndex(base, 'a1', -5).toIndex, 0);
assert.equal(moveGoalToIndex(base, 'a1', -5).changed, false);
assert.equal(moveGoalToIndex(base, 'a1', 99).toIndex, 2);
assert.deepEqual(moveGoalToIndex(base, 'a1', 99).orderedIds, ['a2', 'a3', 'a1']);
assert.equal(moveGoalToIndex(base, 'a2', 1).changed, false);
assert.equal(moveGoalToIndex(base, 'missing', 0).changed, false);
assert.equal(moveGoalToIndex(base, 'a2', Number.NaN).changed, false);

// Offset helper for ↑/↓ buttons & Alt+Arrow.
assert.deepEqual(moveGoalByOffset(base, 'a2', -1).orderedIds, ['a2', 'a1', 'a3']);
assert.deepEqual(moveGoalByOffset(base, 'a2', 1).orderedIds, ['a1', 'a3', 'a2']);
assert.equal(moveGoalByOffset(base, 'a1', -1).changed, false);
assert.equal(moveGoalByOffset(base, 'missing', 1).changed, false);

console.log('goal order helper tests: all passed');
