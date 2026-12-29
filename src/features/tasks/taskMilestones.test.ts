import assert from 'node:assert/strict';
import { taskMilestones } from './taskMilestones';
import { summarizeCapacity } from './taskOutcomes';

const created = '2026-12-20T08:00:00.000Z';
const started = '2026-12-21T09:00:00.000Z';
const closed = '2026-12-22T17:00:00.000Z';

assert.deepEqual(taskMilestones({
  created_at: created, dtstart_at: started, status: 'COMPLETED',
  completed_at: '2026-12-22T17:05:00.000Z', closed_at: closed, updated_at: '2026-12-29T10:00:00.000Z',
}), [
  { kind: 'created', label: 'Created', at: created },
  { kind: 'started', label: 'Started', at: started },
  { kind: 'closed', label: 'Completed', at: closed, outcome: 'success' },
]);

// Explicit closed_at stays the close moment even after later edits bump updated_at.
assert.deepEqual(taskMilestones({
  created_at: created, status: 'CANCELLED', completed_at: null,
  closed_at: closed, updated_at: '2026-12-29T10:00:00.000Z',
}), [
  { kind: 'created', label: 'Created', at: created },
  { kind: 'closed', label: 'Failed', at: closed, outcome: 'failed' },
]);

// Legacy rows without closed_at fall back to completed_at/updated_at.
assert.equal(taskMilestones({ created_at: created, status: 'CANCELLED', updated_at: closed })[1].at, closed);
assert.deepEqual(taskMilestones({ created_at: created, status: 'NEEDS-ACTION', dtstart_at: started }), [
  { kind: 'created', label: 'Created', at: created },
  { kind: 'started', label: 'Started', at: started },
]);

const now = new Date('2026-12-29T12:00:00.000Z');
const summary = summarizeCapacity([
  { outcome: 'success', closed_at: '2026-12-22T17:00:00.000Z' },
  { outcome: 'failed', closed_at: '2026-12-23T17:00:00.000Z' },
  { outcome: 'success', closed_at: '2026-10-01T17:00:00.000Z' },
], now, 30);
assert.deepEqual(summary, {
  success: 2, failed: 1, total: 3, successRate: 2 / 3,
  recentSuccess: 1, recentFailed: 1, recentTotal: 2,
});
console.log('task milestone/outcome tests: all passed');
