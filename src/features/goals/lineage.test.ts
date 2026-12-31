import assert from 'node:assert/strict';
import {
  availableGoalLineages,
  canonicalGoalIdForLineage,
  collapseGoalLineages,
  indexGoalLineages,
  lineageVersionsForGoalId,
  linkedGoalLineagesForTask,
} from './lineage';

type TestGoal = {
  id: string;
  date: string;
  position: number;
  created_at: string;
  title: string;
  status: string;
  criterion?: string | null;
  notes?: string | null;
  carried_from: string | null;
  lineage_id?: string | null;
};

const goals: TestGoal[] = [
  {
    id: 'g1',
    date: '2026-12-29',
    position: 0,
    created_at: '2026-12-29T08:00:00Z',
    title: 'Write report',
    status: 'carried',
    criterion: 'Draft sent',
    carried_from: null,
    lineage_id: 'g1',
  },
  {
    id: 'g2',
    date: '2026-12-30',
    position: 1,
    created_at: '2026-12-30T08:00:00Z',
    title: 'Write report v2',
    status: 'carried',
    criterion: 'Final sent',
    carried_from: 'g1',
    lineage_id: 'g1',
  },
  {
    id: 'g3',
    date: '2026-12-31',
    position: 0,
    created_at: '2026-12-31T08:00:00Z',
    title: 'Write report final',
    status: 'pending',
    criterion: 'Published',
    carried_from: 'g2',
    lineage_id: 'g1',
  },
  {
    id: 'other',
    date: '2026-12-31',
    position: 1,
    created_at: '2026-12-31T09:00:00Z',
    title: 'Unrelated goal',
    status: 'pending',
    carried_from: null,
    lineage_id: 'other',
  },
];

const index = indexGoalLineages(goals);
assert.equal(index.byLineage.size, 2);
assert.equal(index.byLineage.get('g1')?.tip.id, 'g3');
assert.deepEqual(index.byLineage.get('g1')?.versions.map((g) => g.id), ['g1', 'g2', 'g3']);
assert.equal(index.byGoalId.get('g2'), 'g1');

// Unmigrated rows fall back to the carried_from root.
const legacy: TestGoal[] = [
  { ...goals[0], lineage_id: null },
  { ...goals[1], lineage_id: null },
];
const legacyIndex = indexGoalLineages(legacy);
assert.deepEqual([...legacyIndex.byLineage.keys()], ['g1']);
assert.equal(legacyIndex.byLineage.get('g1')?.tip.id, 'g2');

// Collapse all visible versions into one logical card (latest representative + history).
const collapsed = collapseGoalLineages(goals, goals);
assert.equal(collapsed.length, 2);
const reportCard = collapsed.find((card) => card.lineage.id === 'g1');
assert.equal(reportCard?.goal.id, 'g3');
assert.deepEqual(reportCard?.history.map((g) => g.id), ['g1', 'g2']);

// Range ending yesterday keeps yesterday's snapshot as representative and hides future versions.
const yesterday = goals.filter((g) => g.date === '2026-12-30');
const collapsedYesterday = collapseGoalLineages(goals, yesterday);
assert.equal(collapsedYesterday.length, 1);
assert.equal(collapsedYesterday[0].goal.id, 'g2');
assert.deepEqual(collapsedYesterday[0].history.map((g) => g.id), ['g1']);

// Task linked through multiple historical rows collapses to one lineage/tip.
const links = [
  { goal_id: 'g1', task_id: 't1' },
  { goal_id: 'g2', task_id: 't1' },
  { goal_id: 'g3', task_id: 't1' },
  { goal_id: 'other', task_id: 't1' },
  { goal_id: 'g1', task_id: 't2' },
];
const linked = linkedGoalLineagesForTask('t1', links, index);
assert.deepEqual(linked.map((lineage) => lineage.tip.id), ['g3', 'other']);
assert.equal(canonicalGoalIdForLineage('g1', index), 'g3');
assert.equal(canonicalGoalIdForLineage('missing', index), 'missing');
assert.deepEqual(lineageVersionsForGoalId('g2', index).map((g) => g.id), ['g1', 'g2', 'g3']);

const available = availableGoalLineages(index, new Set(['g1']));
assert.deepEqual(available.map((lineage) => lineage.id), ['other']);
