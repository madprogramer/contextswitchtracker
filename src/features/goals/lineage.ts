import type { GoalTaskLink } from './types';
import { compareGoals } from './order';

/**
 * Goal carry-over lineage helpers.
 *
 * Daily goals remain version snapshots (so edits and dates stay in history),
 * while a carried-over chain is one logical goal:
 * - `lineage_id` is shared by every version of the same goal;
 * - task links attach to the logical goal and are canonicalized onto the
 *   current tip version (`goal_tasks.goal_id`), never duplicated per carry;
 * - UI collapses each lineage to its latest visible version and exposes the
 *   earlier snapshots as Goal history.
 */

export type LineageGoal = {
  id: string;
  date: string;
  position: number;
  created_at?: string;
  title: string;
  status: string;
  criterion?: string | null;
  notes?: string | null;
  carried_from: string | null;
  lineage_id?: string | null;
};

export type GoalLineage<T extends LineageGoal> = {
  id: string;
  /** Latest version of this logical goal (the canonical link target). */
  tip: T;
  /** Every loaded version, oldest to newest. */
  versions: T[];
};

export type GoalLineageIndex<T extends LineageGoal> = {
  byLineage: Map<string, GoalLineage<T>>;
  /** Goal version id → lineage id. */
  byGoalId: Map<string, string>;
};

/** Chronological version order: date, then creation time, then id. */
export function compareGoalVersions(a: LineageGoal, b: LineageGoal): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  const ac = a.created_at ?? '';
  const bc = b.created_at ?? '';
  if (ac !== bc) return ac.localeCompare(bc);
  return a.id.localeCompare(b.id);
}

/**
 * Resolve a version's lineage key. Uses `lineage_id` when present and falls
 * back to following `carried_from` to its root for older/unmigrated rows.
 */
export function goalLineageId(goal: LineageGoal, byGoalId: Map<string, LineageGoal>): string {
  if (goal.lineage_id) return goal.lineage_id;
  let current: LineageGoal | undefined = goal;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    if (current.lineage_id) return current.lineage_id;
    seen.add(current.id);
    if (!current.carried_from) return current.id;
    current = byGoalId.get(current.carried_from);
  }
  return goal.id;
}

export function indexGoalLineages<T extends LineageGoal>(goals: readonly T[]): GoalLineageIndex<T> {
  const byGoalId = new Map(goals.map((g) => [g.id, g] as const));
  const grouped = new Map<string, T[]>();
  for (const goal of goals) {
    const lineageId = goalLineageId(goal, byGoalId);
    const list = grouped.get(lineageId);
    if (list) list.push(goal);
    else grouped.set(lineageId, [goal]);
  }
  const byLineage = new Map<string, GoalLineage<T>>();
  const versionLineage = new Map<string, string>();
  for (const [id, versions] of grouped) {
    versions.sort(compareGoalVersions);
    byLineage.set(id, { id, tip: versions[versions.length - 1], versions });
    for (const version of versions) versionLineage.set(version.id, id);
  }
  return { byLineage, byGoalId: versionLineage };
}

/** All versions of the lineage containing `goalId`. */
export function lineageVersionsForGoalId<T extends LineageGoal>(
  goalId: string,
  index: GoalLineageIndex<T>,
): T[] {
  const lineageId = index.byGoalId.get(goalId);
  if (!lineageId) return [];
  return index.byLineage.get(lineageId)?.versions ?? [];
}

/** Canonical goal row that should hold task links for `goalId`'s lineage. */
export function canonicalGoalIdForLineage<T extends LineageGoal>(
  goalId: string,
  index: GoalLineageIndex<T>,
): string {
  const lineageId = index.byGoalId.get(goalId);
  if (!lineageId) return goalId;
  return index.byLineage.get(lineageId)?.tip.id ?? goalId;
}

/** Collapse a task's links to at most one entry per logical goal (its tip). */
export function linkedGoalLineagesForTask<T extends LineageGoal>(
  taskId: string,
  links: readonly Pick<GoalTaskLink, 'goal_id' | 'task_id'>[],
  index: GoalLineageIndex<T>,
): GoalLineage<T>[] {
  const ids = new Set<string>();
  const result: GoalLineage<T>[] = [];
  for (const link of links) {
    if (link.task_id !== taskId) continue;
    const lineageId = index.byGoalId.get(link.goal_id);
    if (!lineageId || ids.has(lineageId)) continue;
    const lineage = index.byLineage.get(lineageId);
    if (!lineage) continue;
    ids.add(lineageId);
    result.push(lineage);
  }
  return result;
}

/** Logical goal choices for the link picker: one entry per lineage, newest first. */
export function availableGoalLineages<T extends LineageGoal>(
  index: GoalLineageIndex<T>,
  linkedLineageIds: ReadonlySet<string>,
): GoalLineage<T>[] {
  return [...index.byLineage.values()]
    .filter((lineage) => !linkedLineageIds.has(lineage.id))
    .sort((a, b) => compareGoalVersions(b.tip, a.tip));
}

export type CollapsedGoalCard<T extends LineageGoal> = {
  /** Latest visible version, shown as the card. */
  goal: T;
  lineage: GoalLineage<T>;
  /** Earlier snapshots leading up to the shown version (excludes later/future ones). */
  history: T[];
};

/**
 * Collapse visible goal versions by lineage. Each lineage appears once, at its
 * latest version within `visibleGoals`, with all earlier versions as history.
 */
export function collapseGoalLineages<T extends LineageGoal>(
  allGoals: readonly T[],
  visibleGoals: readonly T[],
): CollapsedGoalCard<T>[] {
  const index = indexGoalLineages(allGoals);
  const visibleByLineage = new Map<string, T[]>();
  for (const goal of visibleGoals) {
    const lineageId = index.byGoalId.get(goal.id);
    if (!lineageId) continue;
    const list = visibleByLineage.get(lineageId);
    if (list) list.push(goal);
    else visibleByLineage.set(lineageId, [goal]);
  }
  const cards: CollapsedGoalCard<T>[] = [];
  for (const [lineageId, visibleVersions] of visibleByLineage) {
    const lineage = index.byLineage.get(lineageId);
    if (!lineage) continue;
    visibleVersions.sort(compareGoalVersions);
    const goal = visibleVersions[visibleVersions.length - 1];
    const history = lineage.versions.filter((version) => compareGoalVersions(version, goal) < 0);
    cards.push({ goal, lineage, history });
  }
  return cards.sort((a, b) => compareGoals(a.goal, b.goal));
}
