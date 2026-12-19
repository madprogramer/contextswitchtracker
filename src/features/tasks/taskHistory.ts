import { toLocalDateString } from '@/lib/utils/date';

export interface TaskHistoryInput {
  created_at: string;
  completed_at: string | null;
  status: string;
  updated_at?: string | null;
}

export interface TaskHistoryPoint {
  /** Local day key (YYYY-MM-DD). */
  date: string;
  /** Tasks created on this day. */
  created: number;
  /** Tasks completed on this day (status COMPLETED). */
  closed: number;
  /** Tasks still open at the end of this day (retrospective from created/completed timestamps). */
  outstanding: number;
}

const HISTORY_MAX_DAYS = 365;

/** Local-day keys ending today, oldest first. */
export function lastNDays(n: number, now: Date = new Date()): string[] {
  const out: string[] = [];
  const count = Math.max(1, Math.min(n, HISTORY_MAX_DAYS));
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    out.push(toLocalDateString(d));
  }
  return out;
}

/** Local-day keys from the earliest task's creation day through today (capped). */
export function daysFromEarliest(tasks: TaskHistoryInput[], now: Date = new Date()): string[] {
  if (tasks.length === 0) return lastNDays(1, now);
  let earliest = new Date(tasks[0].created_at);
  for (const t of tasks) {
    const d = new Date(t.created_at);
    if (d.getTime() < earliest.getTime()) earliest = d;
  }
  const start = new Date(earliest.getFullYear(), earliest.getMonth(), earliest.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: string[] = [];
  for (let d = start; d <= end && out.length < HISTORY_MAX_DAYS; d.setDate(d.getDate() + 1)) {
    out.push(toLocalDateString(d));
  }
  return out.length > 0 ? out : lastNDays(1, now);
}

/**
 * Retrospective daily task history from current task rows.
 *
 * - `closed` counts tasks with status COMPLETED by `completed_at` (fallback
 *   `updated_at`/`created_at` if a completed row has no timestamp).
 * - `outstanding` at the end of a day counts tasks created on/before that day
 *   and not yet completed then.
 * - CANCELLED tasks are ignored. Re-opened tasks lose `completed_at`, and
 *   deleted tasks disappear, so past days reflect the current rows.
 */
export function computeTaskHistory(tasks: TaskHistoryInput[], dayKeys: string[]): TaskHistoryPoint[] {
  const rows = tasks
    .filter((t) => t.status !== 'CANCELLED')
    .map((t) => {
      const created = new Date(t.created_at).getTime();
      let closed: number | null = null;
      if (t.status === 'COMPLETED') {
        const stamp = t.completed_at ?? t.updated_at ?? t.created_at;
        closed = new Date(stamp).getTime();
      }
      return {
        created,
        closed,
        createdKey: toLocalDateString(new Date(t.created_at)),
        closedKey: closed != null ? toLocalDateString(new Date(closed)) : null,
      };
    });

  return dayKeys.map((date) => {
    const [y, m, d] = date.split('-').map(Number);
    const endMs = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    let created = 0;
    let closed = 0;
    let outstanding = 0;
    for (const r of rows) {
      if (r.createdKey === date) created += 1;
      if (r.closedKey === date) closed += 1;
      if (r.created <= endMs && (r.closed == null || r.closed > endMs)) outstanding += 1;
    }
    return { date, created, closed, outstanding };
  });
}
