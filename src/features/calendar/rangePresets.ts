import { toLocalDateString } from '@/lib/utils/date';

export type SchedulePreset = 'today' | 'tomorrow' | 'next7' | 'thisWeek' | 'nextWeek' | 'custom';

export const SCHEDULE_PRESETS: { value: SchedulePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'next7', label: 'Next 7 days' },
  { value: 'thisWeek', label: 'This week' },
  { value: 'nextWeek', label: 'Next week' },
  { value: 'custom', label: 'Custom' },
];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * Upcoming-oriented ranges (unlike `getDateBounds`, which looks back).
 * Bounds are day-aligned so they are stable between renders within a day.
 */
export function scheduleBounds(preset: SchedulePreset, custom?: { from: string; to: string }, now = new Date()) {
  const today = startOfDay(now);
  switch (preset) {
    case 'today':
      return { from: today, to: endOfDay(today) };
    case 'tomorrow': {
      const t = addDays(today, 1);
      return { from: t, to: endOfDay(t) };
    }
    case 'next7':
      return { from: today, to: endOfDay(addDays(today, 6)) };
    case 'thisWeek':
    case 'nextWeek': {
      const monday = addDays(today, -((today.getDay() + 6) % 7) + (preset === 'nextWeek' ? 7 : 0));
      return { from: monday, to: endOfDay(addDays(monday, 6)) };
    }
    case 'custom': {
      const from = custom?.from ? new Date(`${custom.from}T00:00:00`) : today;
      const to = custom?.to ? endOfDay(new Date(`${custom.to}T00:00:00`)) : endOfDay(addDays(today, 6));
      return to < from ? { from, to: endOfDay(from) } : { from, to };
    }
  }
}

export function rangeLabel(from: Date, to: Date) {
  const a = toLocalDateString(from);
  const b = toLocalDateString(to);
  return a === b ? a : `${a} – ${b}`;
}
