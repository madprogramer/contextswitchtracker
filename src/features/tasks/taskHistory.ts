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
  /** Total tasks closed on this day (`closedSuccess + closedFailed`). */
  closed: number;
  /** Tasks successfully completed on this day (status COMPLETED). */
  closedSuccess: number;
  /** Tasks failed/cancelled on this day (status CANCELLED). */
  closedFailed: number;
  /** Tasks still open at the end of this day (retrospective from created/closed timestamps). */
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
 * - `closedSuccess` counts COMPLETED tasks by `completed_at` (fallback
 *   `updated_at`/`created_at` if a completed row has no timestamp).
 * - `closedFailed` counts CANCELLED/failed tasks by the failure update time
 *   (`updated_at`, with `completed_at`/`created_at` as fallbacks). Failed
 *   tasks are closes too, so they stop counting as outstanding from that day.
 * - `outstanding` at the end of a day counts tasks created on/before that day
 *   and not yet closed (successfully or failed) then.
 * - Re-opened tasks lose `completed_at` and status, and deleted tasks
 *   disappear, so past days reflect the current rows.
 */
export function computeTaskHistory(tasks: TaskHistoryInput[], dayKeys: string[]): TaskHistoryPoint[] {
  const rows = tasks.map((t) => {
    const created = new Date(t.created_at).getTime();
    let closed: number | null = null;
    let outcome: 'success' | 'failed' | null = null;
    if (t.status === 'COMPLETED') {
      const stamp = t.completed_at ?? t.updated_at ?? t.created_at;
      closed = new Date(stamp).getTime();
      outcome = 'success';
    } else if (t.status === 'CANCELLED') {
      const stamp = t.updated_at ?? t.completed_at ?? t.created_at;
      closed = new Date(stamp).getTime();
      outcome = 'failed';
    }
    return {
      created,
      closed,
      outcome,
      createdKey: toLocalDateString(new Date(t.created_at)),
      closedKey: closed != null ? toLocalDateString(new Date(closed)) : null,
    };
  });

  return dayKeys.map((date) => {
    const [y, m, d] = date.split('-').map(Number);
    const endMs = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    let created = 0;
    let closedSuccess = 0;
    let closedFailed = 0;
    let outstanding = 0;
    for (const r of rows) {
      if (r.createdKey === date) created += 1;
      if (r.closedKey === date) {
        if (r.outcome === 'success') closedSuccess += 1;
        else if (r.outcome === 'failed') closedFailed += 1;
      }
      if (r.created <= endMs && (r.closed == null || r.closed > endMs)) outstanding += 1;
    }
    return { date, created, closed: closedSuccess + closedFailed, closedSuccess, closedFailed, outstanding };
  });
}
