/**
 * Pure ordering helpers for daily goals (#31).
 * Goals are ordered `position` ascending inside each date; dates never mix.
 */

export type OrderableGoal = {
  id: string;
  date: string;
  position: number;
  created_at?: string;
};

export function compareGoals(a: OrderableGoal, b: OrderableGoal): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  if (a.position !== b.position) return a.position - b.position;
  const ac = a.created_at ?? '';
  const bc = b.created_at ?? '';
  if (ac !== bc) return ac.localeCompare(bc);
  return a.id.localeCompare(b.id);
}

export function sortGoals<T extends OrderableGoal>(goals: readonly T[]): T[] {
  return [...goals].sort(compareGoals);
}

/** Ordered goal ids for one date (the only array sent to `reorder_goals`). */
export function orderedIdsForDate(goals: readonly OrderableGoal[], date: string): string[] {
  return sortGoals(goals.filter((g) => g.date === date)).map((g) => g.id);
}

/** Position of a goal inside its own date, or -1 when not found. */
export function orderIndexForDate(goals: readonly OrderableGoal[], id: string): number {
  const goal = goals.find((g) => g.id === id);
  if (!goal) return -1;
  return orderedIdsForDate(goals, goal.date).indexOf(id);
}

/** Next `position` for a new/carried-over goal on a date (`max + 1`, or 0). */
export function nextGoalPosition(goals: readonly Pick<OrderableGoal, 'date' | 'position'>[], date: string): number {
  let max = -1;
  for (const g of goals) {
    if (g.date === date && g.position > max) max = g.position;
  }
  return max + 1;
}

export type ReorderResult<T extends OrderableGoal> = {
  goals: T[];
  /** Full ordered id list for the affected date (for `reorder_goals`). */
  orderedIds: string[];
  changed: boolean;
  date: string | null;
  fromIndex: number;
  toIndex: number;
};

/**
 * Move a goal to `targetIndex` within its own date, compacting positions to
 * `0..n-1` for that date and leaving all other dates untouched.
 */
export function moveGoalToIndex<T extends OrderableGoal>(
  goals: readonly T[],
  id: string,
  targetIndex: number,
): ReorderResult<T> {
  const existing = goals.find((g) => g.id === id);
  if (!existing) {
    return { goals: [...goals], orderedIds: [], changed: false, date: null, fromIndex: -1, toIndex: -1 };
  }

  const date = existing.date;
  const dayGoals = sortGoals(goals.filter((g) => g.date === date));
  const orderedIds = dayGoals.map((g) => g.id);
  const fromIndex = orderedIds.indexOf(id);
  const requested = Number.isFinite(targetIndex) ? Math.trunc(targetIndex) : fromIndex;
  const toIndex = Math.max(0, Math.min(dayGoals.length - 1, requested));

  if (toIndex === fromIndex) {
    return { goals: sortGoals(goals), orderedIds, changed: false, date, fromIndex, toIndex };
  }

  const reordered = [...dayGoals];
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);

  const positionById = new Map(reordered.map((g, i) => [g.id, i]));
  const next = goals.map((g) =>
    g.date === date ? { ...g, position: positionById.get(g.id) ?? g.position } : g,
  );

  return {
    goals: sortGoals(next),
    orderedIds: reordered.map((g) => g.id),
    changed: true,
    date,
    fromIndex,
    toIndex,
  };
}

/** Move a goal up (-1) or down (+1) within its date. */
export function moveGoalByOffset<T extends OrderableGoal>(
  goals: readonly T[],
  id: string,
  delta: number,
): ReorderResult<T> {
  const current = orderIndexForDate(goals, id);
  if (current < 0) {
    return { goals: [...goals], orderedIds: [], changed: false, date: null, fromIndex: -1, toIndex: -1 };
  }
  return moveGoalToIndex(goals, id, current + delta);
}

export function groupGoalsByDate<T extends OrderableGoal>(
  goals: readonly T[],
): Array<{ date: string; goals: T[] }> {
  const groups: Array<{ date: string; goals: T[] }> = [];
  for (const goal of sortGoals(goals)) {
    const last = groups[groups.length - 1];
    if (last && last.date === goal.date) last.goals.push(goal);
    else groups.push({ date: goal.date, goals: [goal] });
  }
  return groups;
}
