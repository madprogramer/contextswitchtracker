import { toLocalDateString } from '@/lib/utils/date';

/**
 * Task due/start values as edited in forms: a local date plus an optional time.
 *
 * Storage convention (see migration 20261213170000_task_scheduling):
 * - date-only due   -> 23:59 local, `due_all_day = true`
 * - date-only start -> 00:00 local, `dtstart_all_day = true`
 */
export type DateTimeField = { date: string; time: string };

export const EMPTY_FIELD: DateTimeField = { date: '', time: '' };

const pad = (n: number) => String(n).padStart(2, '0');

export function fieldToStored(field: DateTimeField, kind: 'due' | 'start'): { iso: string | null; allDay: boolean } {
  if (!field.date) return { iso: null, allDay: false };
  const time = field.time || (kind === 'due' ? '23:59' : '00:00');
  const d = new Date(`${field.date}T${time}:00`);
  if (Number.isNaN(d.getTime())) return { iso: null, allDay: false };
  return { iso: d.toISOString(), allDay: !field.time };
}

/** `allDay` null = flag unknown (column not migrated): fall back to the 23:59 / 00:00 convention. */
export function storedToField(iso: string | null, allDay: boolean | null | undefined, kind: 'due' | 'start'): DateTimeField {
  if (!iso) return EMPTY_FIELD;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return EMPTY_FIELD;
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const conventional = kind === 'due' ? hhmm === '23:59' : hhmm === '00:00';
  const dateOnly = allDay ?? conventional;
  return { date: toLocalDateString(d), time: dateOnly ? '' : hhmm };
}

/** Human label: "Mon 15 Dec" or "Mon 15 Dec 14:00". */
export function formatTaskWhen(iso: string, allDay: boolean | null | undefined, kind: 'due' | 'start'): string {
  const field = storedToField(iso, allDay, kind);
  const d = new Date(`${field.date}T00:00:00`);
  const date = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return field.time ? `${date} ${field.time}` : date;
}

/* ---------- quick-add parsing (todo.txt-ish) ---------- */

const WEEKDAY_ALIASES: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

/** Resolves `today`, `tomorrow`/`tmr`, weekday names (next occurrence, today counts), `+3d`, `+2w`, or `YYYY-MM-DD`. */
export function resolveDateWord(word: string, now = new Date()): string | null {
  const w = word.toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const add = (n: number) => toLocalDateString(new Date(base.getFullYear(), base.getMonth(), base.getDate() + n));
  if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return Number.isNaN(new Date(`${w}T00:00:00`).getTime()) ? null : w;
  if (w === 'today' || w === 'tod') return add(0);
  if (w === 'tomorrow' || w === 'tmr' || w === 'tom') return add(1);
  const rel = w.match(/^\+(\d{1,3})([dw])$/);
  if (rel) return add(Number(rel[1]) * (rel[2] === 'w' ? 7 : 1));
  const idx = WEEKDAY_ALIASES[w];
  if (idx !== undefined) return add((idx - base.getDay() + 7) % 7);
  return null;
}

function parseTime(t: string): string | null {
  const m = t.match(/^(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** `fri`, `fri@14`, `2026-12-15@9:30`, `tomorrow@14:00` -> field. */
function parseWhen(value: string, now: Date): DateTimeField | null {
  const [datePart, timePart] = value.split('@');
  const date = resolveDateWord(datePart, now);
  if (!date) return null;
  if (timePart === undefined) return { date, time: '' };
  const time = parseTime(timePart);
  return time ? { date, time } : null;
}

export type QuickTask = {
  title: string;
  due: DateTimeField;
  start: DateTimeField;
  priority: number;
  listName: string | null;
  /** Tokens that looked like syntax but couldn't be parsed (kept in the title). */
  unparsed: string[];
};

const PRIORITY_WORDS: Record<string, number> = { high: 1, hi: 1, med: 5, medium: 5, low: 9, lo: 9 };

/**
 * Parses quick-add text:
 * - `due:fri`, `due:tomorrow@14:00`, `due:2026-12-15`, `due:+3d`
 * - `start:mon@9`
 * - `!1`..`!9`, `!high`, `!med`, `!low` (RFC 5545 PRIORITY, 1 = highest)
 * - `+ListName` (existing task list, case-insensitive)
 */
export function parseQuickTask(text: string, now = new Date()): QuickTask {
  const out: QuickTask = { title: '', due: EMPTY_FIELD, start: EMPTY_FIELD, priority: 0, listName: null, unparsed: [] };
  const kept: string[] = [];
  for (const token of text.trim().split(/\s+/)) {
    const lower = token.toLowerCase();
    if (lower.startsWith('due:') || lower.startsWith('start:')) {
      const isDue = lower.startsWith('due:');
      const parsed = parseWhen(token.slice(isDue ? 4 : 6), now);
      if (parsed) {
        if (isDue) out.due = parsed;
        else out.start = parsed;
        continue;
      }
      out.unparsed.push(token);
    } else if (/^!([1-9])$/.test(token)) {
      out.priority = Number(token.slice(1));
      continue;
    } else if (lower.startsWith('!') && PRIORITY_WORDS[lower.slice(1)]) {
      out.priority = PRIORITY_WORDS[lower.slice(1)];
      continue;
    } else if (/^\+\S+$/.test(token) && !/^\+\d+[dw]$/i.test(token)) {
      out.listName = token.slice(1);
      continue;
    }
    if (token) kept.push(token);
  }
  out.title = kept.join(' ');
  return out;
}
