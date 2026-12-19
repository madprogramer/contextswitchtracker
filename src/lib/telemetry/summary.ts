import { FEATURE_CATALOGUE, featureCategory, featureLabel, isKnownFeature } from './features';

export type TelemetryRow = {
  feature: string;
  day: string;
  count: number;
  last_used_at?: string | null;
};

export type UsageBucket = 'hot' | 'warm' | 'languishing' | 'retired';

export type FeatureUsage = {
  feature: string;
  label: string;
  category: string;
  known: boolean;
  total7: number;
  total30: number;
  total90: number;
  activeDays90: number;
  lastUsed: string | null;
  bucket: UsageBucket;
};

export const USAGE_WINDOWS = {
  hotDays: 7,
  warmDays: 30,
  longDays: 90,
} as const;

/** Whole days from `from` to `to`, both `YYYY-MM-DD` (UTC midnight arithmetic). */
export function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((b - a) / 86400000);
}

export function usageBucket(lastUsed: string | null, known: boolean, today: string): UsageBucket {
  if (!known) return 'retired';
  if (!lastUsed) return 'languishing';
  const age = dayDiff(lastUsed, today);
  if (Number.isFinite(age) && age < USAGE_WINDOWS.hotDays) return 'hot';
  if (Number.isFinite(age) && age < USAGE_WINDOWS.warmDays) return 'warm';
  return 'languishing';
}

/**
 * Aggregates `(feature, day, count)` rows into per-feature stats for the usage
 * page. Every catalogued feature is included (so never-used features show up
 * as languishing); unknown/retired names found in the data are kept too.
 */
export function summarizeUsage(rows: TelemetryRow[], today: string): FeatureUsage[] {
  const byFeature = new Map<string, { total7: number; total30: number; total90: number; activeDays90: number; lastUsed: string | null }>();

  for (const row of rows) {
    if (!row || typeof row.feature !== 'string' || !row.feature) continue;
    const count = Number.isFinite(row.count) && row.count > 0 ? row.count : 0;
    if (count === 0) continue;
    const age = dayDiff(row.day, today);
    if (!Number.isFinite(age)) continue;
    const stats = byFeature.get(row.feature) ?? { total7: 0, total30: 0, total90: 0, activeDays90: 0, lastUsed: null };
    if (age >= 0 && age < USAGE_WINDOWS.hotDays) stats.total7 += count;
    if (age >= 0 && age < USAGE_WINDOWS.warmDays) stats.total30 += count;
    if (age >= 0 && age < USAGE_WINDOWS.longDays) {
      stats.total90 += count;
      stats.activeDays90 += 1;
    }
    if (stats.lastUsed === null || row.day > stats.lastUsed) stats.lastUsed = row.day;
    byFeature.set(row.feature, stats);
  }

  const names = new Set<string>(FEATURE_CATALOGUE.map((f) => f.name));
  for (const name of byFeature.keys()) names.add(name);

  const out: FeatureUsage[] = [];
  for (const feature of names) {
    const stats = byFeature.get(feature) ?? { total7: 0, total30: 0, total90: 0, activeDays90: 0, lastUsed: null };
    const known = isKnownFeature(feature);
    out.push({
      feature,
      label: known ? featureLabel(feature) : feature,
      category: known ? featureCategory(feature) : 'Retired',
      known,
      ...stats,
      bucket: usageBucket(stats.lastUsed, known, today),
    });
  }

  const bucketRank: Record<UsageBucket, number> = { hot: 0, warm: 1, languishing: 2, retired: 3 };
  out.sort((a, b) =>
    bucketRank[a.bucket] - bucketRank[b.bucket] ||
    b.total90 - a.total90 ||
    b.total30 - a.total30 ||
    a.label.localeCompare(b.label),
  );
  return out;
}

export function groupUsage(usage: FeatureUsage[]): Record<UsageBucket, FeatureUsage[]> {
  const groups: Record<UsageBucket, FeatureUsage[]> = { hot: [], warm: [], languishing: [], retired: [] };
  for (const item of usage) groups[item.bucket].push(item);
  return groups;
}
