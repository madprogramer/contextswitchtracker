import assert from 'node:assert/strict';
import {
  OWNER_LANE_KEY,
  buildDelegationLayout,
  buildExecutionTree,
  delegationWindow,
  executionDurationMs,
  executionLineage,
  flattenExecutionTree,
  formatDuration,
  originForNewExecution,
  summarizeExecutions,
  unionMs,
  type ExecutionLike,
} from './executions';

const at = (h: number, m = 0, s = 0) => new Date(2026, 11, 26, h, m, s, 0).toISOString();

function exec(partial: Partial<ExecutionLike> & Pick<ExecutionLike, 'id' | 'started_at'>): ExecutionLike {
  return {
    task_id: 'task-1',
    parent_execution_id: null,
    origin: 'internal',
    actor_type: 'machine',
    actor_label: 'local-sh',
    ended_at: null,
    status: 'completed',
    source: 'manual',
    ...partial,
  };
}

// Durations derive from timestamps; running runs count up to `now` and never negative.
const done = exec({ id: 'e1', started_at: at(10), ended_at: at(10, 30), status: 'completed' });
assert.equal(executionDurationMs(done, new Date(at(12)).getTime()), 30 * 60 * 1000);
const running = exec({ id: 'e2', started_at: at(10), status: 'running' });
assert.equal(executionDurationMs(running, new Date(at(10, 45)).getTime()), 45 * 60 * 1000);
assert.equal(executionDurationMs(exec({ id: 'e3', started_at: at(10), ended_at: at(9), status: 'completed' })), 0);

// Union of intervals merges overlaps/adjacency.
assert.equal(unionMs([]), 0);
assert.equal(unionMs([
  { start: 0, end: 10 },
  { start: 5, end: 15 },
  { start: 15, end: 20 },
  { start: 30, end: 35 },
]), 25);
assert.equal(formatDuration(0), '0m');
assert.equal(formatDuration(45 * 1000), '45s');
assert.equal(formatDuration(12 * 60 * 1000), '12m');
assert.equal(formatDuration((2 * 60 + 14) * 60 * 1000), '2h 14m');
assert.equal(formatDuration(24 * 60 * 60 * 1000), '1d');
assert.equal(formatDuration(27 * 60 * 60 * 1000), '1d 3h');

// Totals: own vs delegated/machine vs person; summed duration vs wall-clock union.
const now = new Date(at(11, 30)).getTime();
const sample: ExecutionLike[] = [
  exec({ id: 'self', started_at: at(9), ended_at: at(9, 30), actor_type: 'self', actor_label: null, status: 'completed' }),
  exec({ id: 'm1', started_at: at(9, 15), ended_at: at(10, 15), actor_label: 'remote-ai', status: 'completed' }),
  exec({ id: 'm2', started_at: at(9, 45), ended_at: at(10, 15), parent_execution_id: 'm1', origin: 'delegation', actor_label: 'local-sh', status: 'failed' }),
  exec({ id: 'p1', started_at: at(10, 30), ended_at: at(11), actor_type: 'person', actor_label: 'peer', status: 'completed' }),
];
const summary = summarizeExecutions(sample, now);
assert.equal(summary.count, 4);
assert.equal(summary.completedCount, 3);
assert.equal(summary.failedCount, 1);
assert.equal(summary.runningCount, 0);
assert.equal(summary.ownMs, 30 * 60 * 1000);
assert.equal(summary.machineMs, 90 * 60 * 1000);
assert.equal(summary.personMs, 30 * 60 * 1000);
assert.equal(summary.delegatedMs, 120 * 60 * 1000);
assert.equal(summary.totalMs, 150 * 60 * 1000);
assert.equal(summary.wallClockMs, 105 * 60 * 1000);
assert.equal(summary.delegatedWallClockMs, 90 * 60 * 1000);
assert.equal(summary.runningMs, 0);

const runningSummary = summarizeExecutions([
  ...sample,
  exec({ id: 'run', started_at: at(11), status: 'running', actor_label: 'remote-ai' }),
], now);
assert.equal(runningSummary.runningCount, 1);
assert.equal(runningSummary.runningMs, 30 * 60 * 1000);
assert.equal(runningSummary.machineMs, 120 * 60 * 1000);
assert.equal(runningSummary.wallClockMs, 135 * 60 * 1000);

// Tree building: roots/children sorted by start then id, depth assigned, orphans become roots.
const treeInput: ExecutionLike[] = [
  exec({ id: 'b2', started_at: at(10, 10), parent_execution_id: 'a', origin: 'delegation' }),
  exec({ id: 'b1', started_at: at(10, 5), parent_execution_id: 'a', origin: 'delegation' }),
  exec({ id: 'a', started_at: at(10) }),
  exec({ id: 'root2', started_at: at(10, 1) }),
  exec({ id: 'orphan', started_at: at(10, 2), parent_execution_id: 'missing' }),
  exec({ id: 'c', started_at: at(10, 20), parent_execution_id: 'b1', origin: 'delegation' }),
];
const tree = buildExecutionTree(treeInput);
assert.deepEqual(tree.map((n) => n.execution.id), ['a', 'root2', 'orphan']);
assert.equal(tree[0].depth, 0);
assert.deepEqual(tree[0].children.map((n) => n.execution.id), ['b1', 'b2']);
assert.equal(tree[0].children[0].depth, 1);
assert.equal(tree[0].children[0].children[0].execution.id, 'c');
assert.equal(tree[0].children[0].children[0].depth, 2);
assert.equal(flattenExecutionTree(tree).length, treeInput.length);

// Lineage: ancestors + descendants, not siblings.
assert.deepEqual([...executionLineage(treeInput, 'b1')].sort(), ['a', 'b1', 'c']);
assert.deepEqual([...executionLineage(treeInput, 'b2')].sort(), ['a', 'b2']);
assert.deepEqual([...executionLineage(treeInput, 'missing')], ['missing']);

// Origin defaults: root internal/external request; child always delegation.
assert.equal(originForNewExecution(null), 'internal');
assert.equal(originForNewExecution(null, 'external_request'), 'external_request');
assert.equal(originForNewExecution('parent', 'external_request'), 'delegation');

// Stacked layout: owner lane first, actor lanes grouped by label ordered by min depth.
const layoutExecs: ExecutionLike[] = [
  exec({ id: 'root-machine', started_at: at(10), ended_at: at(10, 20), actor_label: 'local-sh' }),
  exec({ id: 'child-remote', started_at: at(10, 5), ended_at: at(10, 25), parent_execution_id: 'root-machine', origin: 'delegation', actor_label: 'remote-ai' }),
  exec({ id: 'grandchild', started_at: at(10, 10), ended_at: at(10, 15), parent_execution_id: 'child-remote', origin: 'delegation', actor_label: 'local-sh' }),
  exec({ id: 'peer', started_at: at(10, 30), ended_at: at(10, 40), actor_type: 'person', actor_label: 'peer-a' }),
  exec({ id: 'own', started_at: at(9, 55), ended_at: at(10, 5), actor_type: 'self', actor_label: null }),
  exec({ id: 'outside', started_at: at(13), ended_at: at(13, 10), actor_label: 'late-machine' }),
];
const layout = buildDelegationLayout({
  executions: layoutExecs,
  ownerItems: [
    { id: 'ev1', kind: 'event', title: 'Morning review', start: at(9, 30), end: at(10) },
    { id: 'in1', kind: 'interruption', title: 'Call', start: at(9, 40), end: at(9, 50) },
  ],
  windowStartMs: new Date(at(9)).getTime(),
  windowEndMs: new Date(at(11)).getTime(),
  now: now,
});
assert.equal(layout.lanes[0].key, OWNER_LANE_KEY);
assert.equal(layout.lanes[0].owner, true);
assert.equal(layout.lanes[0].label, 'You (own time)');
assert.deepEqual(layout.lanes[0].blocks.map((b) => b.kind).sort(), ['event', 'execution', 'interruption']);
// Actor lanes: local-sh (min depth 0) and peer-a (depth 0) sorted by label, remote-ai depth 1;
// `outside` is hidden and its late-machine lane is omitted.
assert.deepEqual(layout.lanes.map((l) => l.label), [
  'You (own time)',
  'Machine · local-sh',
  'Person · peer-a',
  'Machine · remote-ai',
]);
assert.equal(layout.hiddenCount, 1);
// local-sh lane groups both root-machine (depth 0) and grandchild (depth 2).
const shLane = layout.lanes[1];
assert.deepEqual(shLane.blocks.map((b) => b.id), ['root-machine', 'grandchild']);
assert.equal(shLane.blocks[0].leftPct, 50);
assert.equal(shLane.blocks[0].widthPct, (20 / 120) * 100);
assert.equal(shLane.blocks[0].depth, 0);
assert.equal(shLane.blocks[1].depth, 2);
// Edges connect included visible parent/child only.
assert.deepEqual(layout.edges, [
  { fromId: 'root-machine', toId: 'child-remote' },
  { fromId: 'child-remote', toId: 'grandchild' },
]);
assert.ok(layout.lanes.flatMap((l) => l.blocks).every((b) => b.laneIndex === layout.lanes.findIndex((l) => l.key === b.laneKey)));

// Layout clamps blocks to the window and gives running runs a live end.
const clampLayout = buildDelegationLayout({
  executions: [exec({ id: 'clamp', started_at: at(8), ended_at: at(9, 30), status: 'completed' })],
  windowStartMs: new Date(at(9)).getTime(),
  windowEndMs: new Date(at(10)).getTime(),
  now: now,
});
const clampBlock = clampLayout.lanes[1].blocks[0];
assert.equal(clampBlock.leftPct, 0);
assert.equal(clampBlock.widthPct, 50);

// Window fallback pads earliest item and includes now for open/lifetime ranges.
const fallbackBounds = { from: null, to: null };
const win = delegationWindow([
  exec({ id: 'w1', started_at: at(10), ended_at: at(10, 30) }),
], [{ id: 'ev', kind: 'event', title: 'x', start: at(10, 10), end: at(10, 20) }], fallbackBounds, new Date(at(12)).getTime());
assert.equal(win.windowStartMs, new Date(at(9, 30)).getTime());
assert.equal(win.windowEndMs, new Date(at(12)).getTime());
const bounded = delegationWindow([], [], {
  from: new Date(at(9)),
  to: new Date(at(10)),
}, new Date(at(12)).getTime());
assert.equal(bounded.windowStartMs, new Date(at(9)).getTime());
assert.equal(bounded.windowEndMs, new Date(at(10)).getTime());

console.log('execution helper tests: all passed');
