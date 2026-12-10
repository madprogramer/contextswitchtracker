export type DateRangePreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'lifetime';
export type DateRange = DateRangePreset | { from: string; to: string };

export function isCustomRange(range: DateRange): range is { from: string; to: string } {
  return typeof range === 'object' && range !== null && 'from' in range && 'to' in range;
}

export function getDateBounds(range: DateRange): { from: Date | null; to: Date | null } {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (isCustomRange(range)) {
    const from = range.from ? startOfDay(new Date(range.from + 'T00:00:00')) : null;
    const to = range.to ? endOfDay(new Date(range.to + 'T00:00:00')) : null;
    return { from, to };
  }

  if (range === 'today') {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { from: startOfDay(y), to: endOfDay(y) };
  }
  if (range === 'last7') {
    const from = new Date(now);
    from.setDate(from.getDate() - 6);
    return { from: startOfDay(from), to: endOfDay(now) };
  }
  if (range === 'last30') {
    const from = new Date(now);
    from.setDate(from.getDate() - 29);
    return { from: startOfDay(from), to: endOfDay(now) };
  }
  return { from: null, to: null }; // lifetime
}

export function toLocalDateString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDateInputValue(d: Date): string {
  return toLocalDateString(d);
}

export function today(): string {
  return toLocalDateString(new Date());
}

export function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalDateTimeInput(value: string): string {
  return new Date(value).toISOString();
}

export function formatDateTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleString();
}

export function formatTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleTimeString();
}

/** Unambiguous local stamp for exports/logs: `YYYY-MM-DD HH:MM` (keeps the date). */
export function formatStamp(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
