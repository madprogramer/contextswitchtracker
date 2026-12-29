export type TaskMilestoneKind = 'created' | 'started' | 'closed';

export type TaskMilestone = {
  kind: TaskMilestoneKind;
  label: string;
  at: string;
  outcome?: 'success' | 'failed';
};

type TaskMilestoneInput = {
  created_at?: string | null;
  dtstart_at?: string | null;
  status?: string | null;
  completed_at?: string | null;
  closed_at?: string | null;
  updated_at?: string | null;
};

function validIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? value : null;
}

/**
 * Lifecycle milestones projected inline on a Calendar task item:
 * created → started (planned start) → completed/failed (durable close).
 * Closed tasks use explicit `closed_at` before falling back to legacy stamps.
 */
export function taskMilestones(task: TaskMilestoneInput): TaskMilestone[] {
  const out: TaskMilestone[] = [];
  const created = validIso(task.created_at);
  if (created) out.push({ kind: 'created', label: 'Created', at: created });
  const started = validIso(task.dtstart_at);
  if (started) out.push({ kind: 'started', label: 'Started', at: started });
  if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
    const outcome = task.status === 'COMPLETED' ? 'success' : 'failed';
    const closed = validIso(task.closed_at)
      ?? (outcome === 'success'
        ? validIso(task.completed_at) ?? validIso(task.updated_at) ?? created
        : validIso(task.updated_at) ?? validIso(task.completed_at) ?? created);
    if (closed) out.push({ kind: 'closed', label: outcome === 'success' ? 'Completed' : 'Failed', at: closed, outcome });
  }
  return out;
}
