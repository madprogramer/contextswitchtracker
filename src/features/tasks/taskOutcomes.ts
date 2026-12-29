export type DurableOutcome = {
  id?: string;
  task_id?: string;
  outcome: 'success' | 'failed';
  closed_at: string;
  note?: string | null;
};

export type CapacitySummary = {
  success: number;
  failed: number;
  total: number;
  successRate: number | null;
  recentSuccess: number;
  recentFailed: number;
  recentTotal: number;
};

/** Capacity summary over durable outcome rows, optionally plus a recent window. */
export function summarizeCapacity(outcomes: DurableOutcome[], now: Date = new Date(), days = 30): CapacitySummary {
  let success = 0;
  let failed = 0;
  let recentSuccess = 0;
  let recentFailed = 0;
  const cutoff = now.getTime() - Math.max(1, days) * 86400000;
  for (const row of outcomes) {
    if (row.outcome === 'success') success += 1;
    else failed += 1;
    const at = Date.parse(row.closed_at);
    if (Number.isFinite(at) && at >= cutoff && at <= now.getTime() + 86400000) {
      if (row.outcome === 'success') recentSuccess += 1;
      else recentFailed += 1;
    }
  }
  const total = success + failed;
  return {
    success,
    failed,
    total,
    successRate: total > 0 ? success / total : null,
    recentSuccess,
    recentFailed,
    recentTotal: recentSuccess + recentFailed,
  };
}
