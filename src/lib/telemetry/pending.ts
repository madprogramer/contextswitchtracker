/**
 * Pure aggregate arithmetic for the client-side telemetry queue.
 * Counts are kept as `day|feature` -> { feature, day, count }.
 */

export type PendingEntry = { feature: string; day: string; count: number };
export type PendingMap = Record<string, PendingEntry>;

export function pendingKey(day: string, feature: string): string {
  return `${day}|${feature}`;
}

export function addPending(map: PendingMap, feature: string, day: string, count = 1): PendingMap {
  if (!Number.isFinite(count) || count <= 0) return map;
  const key = pendingKey(day, feature);
  const prev = map[key];
  return {
    ...map,
    [key]: { feature, day, count: (prev?.count ?? 0) + Math.floor(count) },
  };
}

export function mergePending(a: PendingMap, b: PendingMap): PendingMap {
  let out = a;
  for (const e of Object.values(b)) out = addPending(out, e.feature, e.day, e.count);
  return out;
}

/** Removes counts that were successfully flushed, keeping events tracked meanwhile. */
export function subtractPending(map: PendingMap, flushed: PendingMap): PendingMap {
  const out: PendingMap = {};
  for (const [key, entry] of Object.entries(map)) {
    const sent = flushed[key]?.count ?? 0;
    const remaining = entry.count - sent;
    if (remaining > 0) out[key] = { ...entry, count: remaining };
  }
  return out;
}

export function parsePending(raw: string | null): PendingMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: PendingMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const { feature, day, count } = value as Partial<PendingEntry>;
      if (typeof feature !== 'string' || !feature || feature.length > 64) continue;
      if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) continue;
      out[key] = { feature, day, count: Math.floor(count) };
    }
    return out;
  } catch {
    return {};
  }
}
