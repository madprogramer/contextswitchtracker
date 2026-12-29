import assert from 'node:assert/strict';
import { computeTaskHistory, type TaskHistoryInput } from './taskHistory';

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const local = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();

const tasks: TaskHistoryInput[] = [
  // Open task created before the range.
  { status: 'NEEDS-ACTION', created_at: local(2026, 12, 1, 9), completed_at: null, updated_at: local(2026, 12, 1, 9) },
  // Successfully completed on Dec 2.
  { status: 'COMPLETED', created_at: local(2026, 12, 1, 10), completed_at: local(2026, 12, 2, 11), updated_at: local(2026, 12, 4, 11) },
  // Failed/cancelled on Dec 3 (completed_at is null for failures; updated_at marks the close).
  { status: 'CANCELLED', created_at: local(2026, 12, 2, 10), completed_at: null, updated_at: local(2026, 12, 3, 15) },
  // Success with missing completed_at falls back to updated_at.
  { status: 'COMPLETED', created_at: local(2026, 12, 3, 9), completed_at: null, updated_at: local(2026, 12, 3, 18) },
  // Created and failed on Dec 4 (both created and failed counts that day).
  { status: 'CANCELLED', created_at: local(2026, 12, 4, 8), completed_at: null, updated_at: local(2026, 12, 4, 16) },
  // Created on Dec 4, still open at end of range.
  { status: 'IN-PROCESS', created_at: local(2026, 12, 4, 9), completed_at: null, updated_at: local(2026, 12, 4, 9) },
  // Completed and later re-opened: not closed and stays outstanding.
  { status: 'NEEDS-ACTION', created_at: local(2026, 12, 2, 8), completed_at: null, updated_at: local(2026, 12, 5, 8) },
];

const dayKeys = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
const history = computeTaskHistory(tasks, dayKeys);
assert.equal(history.length, 4);

const byDate = new Map(history.map((p) => [p.date, p]));
assert.deepEqual(byDate.get('2026-12-01'), {
  date: '2026-12-01', created: 2, closed: 0, closedSuccess: 0, closedFailed: 0, outstanding: 2,
});
assert.deepEqual(byDate.get('2026-12-02'), {
  date: '2026-12-02', created: 2, closed: 1, closedSuccess: 1, closedFailed: 0, outstanding: 3,
});
assert.deepEqual(byDate.get('2026-12-03'), {
  date: '2026-12-03', created: 1, closed: 2, closedSuccess: 1, closedFailed: 1, outstanding: 2,
});
assert.deepEqual(byDate.get('2026-12-04'), {
  date: '2026-12-04', created: 2, closed: 1, closedSuccess: 0, closedFailed: 1, outstanding: 3,
});

// Failed tasks stop counting as outstanding after their failure day.
const failedOnly: TaskHistoryInput[] = [
  { status: 'CANCELLED', created_at: local(2026, 12, 1, 10), completed_at: null, updated_at: local(2026, 12, 3, 10) },
];
const beforeAndAfter = computeTaskHistory(failedOnly, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
assert.deepEqual(beforeAndAfter.map((p) => [p.outstanding, p.closedSuccess, p.closedFailed]), [
  [1, 0, 0],
  [1, 0, 0],
  [0, 0, 1],
  [0, 0, 0],
]);

// Durable outcomes survive re-opens, later edits and archive; closed_at wins over updated_at.
const reopened: TaskHistoryInput[] = [
  {
    status: 'NEEDS-ACTION', created_at: local(2026, 12, 1, 9), completed_at: null,
    closed_at: null, updated_at: local(2026, 12, 5, 9),
  },
  {
    status: 'COMPLETED', created_at: local(2026, 12, 1, 10),
    completed_at: local(2026, 12, 2, 11), closed_at: local(2026, 12, 2, 11),
    updated_at: local(2026, 12, 20, 11),
  },
];
const durable = computeTaskHistory(reopened, ['2026-12-01', '2026-12-02', '2026-12-03'], [
  { task_id: 'a', outcome: 'success', closed_at: local(2026, 12, 2, 11) },
  { task_id: 'a', outcome: 'failed', closed_at: local(2026, 12, 3, 9) },
  { task_id: 'b', outcome: 'success', closed_at: local(2026, 12, 2, 11) },
]);
assert.deepEqual(durable.map((p) => [p.closedSuccess, p.closedFailed, p.closed]), [
  [0, 0, 0],
  [2, 0, 2],
  [0, 1, 1],
]);
// closed_at takes precedence over a later updated_at for outstanding calculations.
const beforeEdit = computeTaskHistory([
  { status: 'COMPLETED', created_at: local(2026, 12, 1, 9), completed_at: local(2026, 12, 1, 10), closed_at: local(2026, 12, 1, 10), updated_at: local(2026, 12, 3, 10) },
], ['2026-12-01', '2026-12-02', '2026-12-03']);
assert.deepEqual(beforeEdit.map((p) => p.outstanding), [0, 0, 0]);

// Archiving an open task stops it counting as outstanding without recording a closure.
const archivedOpen = computeTaskHistory([
  {
    status: 'NEEDS-ACTION', created_at: local(2026, 12, 1, 9), completed_at: null,
    archived_at: local(2026, 12, 2, 15), updated_at: local(2026, 12, 2, 15),
  },
], ['2026-12-01', '2026-12-02', '2026-12-03'], []);
assert.deepEqual(archivedOpen.map((p) => [p.outstanding, p.closed, p.closedSuccess, p.closedFailed]), [
  [1, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
]);

// No tasks still yields zero points for requested days.
assert.deepEqual(computeTaskHistory([], ['2026-12-01']), [{
  date: '2026-12-01', created: 0, closed: 0, closedSuccess: 0, closedFailed: 0, outstanding: 0,
}]);

console.log(`task history tests: all passed (${tz})`);
