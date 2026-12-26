/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';
import type {
  ExecutionActionResult,
  SimpleActionResult,
  TaskExecution,
} from '../types';
import type {
  ExecutionActorType,
  ExecutionOrigin,
  ExecutionSource,
  ExecutionStatus,
} from '@/lib/utils/executions';

export type ExecutionInput = {
  task_id: string;
  parent_execution_id?: string | null;
  origin?: ExecutionOrigin;
  actor_type: ExecutionActorType;
  actor_label?: string | null;
  started_at: string;
  ended_at?: string | null;
  status?: ExecutionStatus;
  source?: ExecutionSource;
  note?: string | null;
};

export type ExecutionPatch = Partial<Pick<
  TaskExecution,
  | 'parent_execution_id'
  | 'origin'
  | 'actor_type'
  | 'actor_label'
  | 'started_at'
  | 'ended_at'
  | 'status'
  | 'note'
>>;

function cleanText(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Consistent status/end fields before sending to the DB constraints. */
function normalizeInterval(input: {
  actor_type: ExecutionActorType;
  parent_execution_id?: string | null;
  origin?: ExecutionOrigin;
  started_at: string;
  ended_at?: string | null;
  status?: ExecutionStatus;
  actor_label?: string | null;
}) {
  const status: ExecutionStatus = input.status ?? (input.ended_at ? 'completed' : 'running');
  const ended_at = status === 'running' ? null : input.ended_at ?? new Date().toISOString();
  const parent = input.actor_type === 'self' ? null : input.parent_execution_id ?? null;
  const origin: ExecutionOrigin = parent
    ? 'delegation'
    : input.origin === 'external_request'
      ? 'external_request'
      : 'internal';
  const actor_label = input.actor_type === 'self' ? null : cleanText(input.actor_label);
  return { status, ended_at, parent_execution_id: parent, origin, actor_label };
}

function friendlyError(error: { message?: string } | null | undefined): string {
  const msg = error?.message ?? 'Unknown error';
  if (/task not found for user|parent execution|self time|delegation origin|parent cycle|origin delegation/i.test(msg)) {
    return msg;
  }
  if (/task_executions_interval_check/i.test(msg)) return 'End time must be after start time, and running entries have no end time.';
  if (/task_executions_self_is_root/i.test(msg)) return 'Own time cannot have a parent delegation.';
  if (/task_executions_origin_matches_parent/i.test(msg)) return 'Child delegations must use origin “Delegation handoff”.';
  if (/does not exist|schema cache/i.test(msg)) return `${msg} — run \`supabase db push\` to apply the task executions migration.`;
  return msg;
}

export function useExecutions() {
  const supabase = createClient();
  const [executions, setExecutions] = useState<TaskExecution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('task_executions')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(5000);
    if (err) setError(friendlyError(err));
    setExecutions((data ?? []) as TaskExecution[]);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addExecution(input: ExecutionInput): Promise<ExecutionActionResult<TaskExecution>> {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return { ok: false, error: 'Not signed in' };
    const normalized = normalizeInterval(input);
    const { data, error: err } = await supabase
      .from('task_executions')
      .insert({
        user_id: userData.user.id,
        task_id: input.task_id,
        ...normalized,
        actor_type: input.actor_type,
        started_at: input.started_at,
        source: input.source ?? 'manual',
        note: cleanText(input.note),
      })
      .select()
      .single();
    if (err) {
      return { ok: false, error: friendlyError(err) };
    }
    const row = data as TaskExecution;
    setExecutions((prev) => [row, ...prev]);
    track(row.status === 'running' ? 'task.execution.start' : 'task.execution.log');
    return { ok: true, row };
  }

  async function finishExecution(id: string, status: ExecutionStatus = 'completed'): Promise<ExecutionActionResult<TaskExecution>> {
    if (status === 'running') return { ok: false, error: 'Cannot stop with running status' };
    const { data, error: err } = await supabase
      .from('task_executions')
      .update({ status, ended_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (err) return { ok: false, error: friendlyError(err) };
    const row = data as TaskExecution;
    setExecutions((prev) => prev.map((e) => (e.id === id ? row : e)));
    track('task.execution.stop');
    return { ok: true, row };
  }

  async function updateExecution(id: string, patch: ExecutionPatch): Promise<ExecutionActionResult<TaskExecution>> {
    const current = executions.find((e) => e.id === id);
    if (!current) return { ok: false, error: 'Execution not found' };
    const merged = {
      actor_type: patch.actor_type ?? current.actor_type,
      parent_execution_id: patch.parent_execution_id !== undefined ? patch.parent_execution_id : current.parent_execution_id,
      origin: patch.origin ?? current.origin,
      started_at: patch.started_at ?? current.started_at,
      ended_at: patch.ended_at !== undefined ? patch.ended_at : current.ended_at,
      status: patch.status ?? current.status,
    };
    const normalized = normalizeInterval(merged);
    const update: Record<string, unknown> = {
      parent_execution_id: normalized.parent_execution_id,
      origin: normalized.origin,
      actor_type: merged.actor_type,
      actor_label: merged.actor_type === 'self'
        ? null
        : patch.actor_label !== undefined
          ? cleanText(patch.actor_label)
          : current.actor_label,
      started_at: merged.started_at,
      ended_at: normalized.ended_at,
      status: normalized.status,
    };
    if (patch.note !== undefined) update.note = cleanText(patch.note);
    const { data, error: err } = await supabase
      .from('task_executions')
      .update(update)
      .eq('id', id)
      .select()
      .single();
    if (err) return { ok: false, error: friendlyError(err) };
    const row = data as TaskExecution;
    setExecutions((prev) => prev.map((e) => (e.id === id ? row : e)));
    track('task.execution.edit');
    return { ok: true, row };
  }

  async function removeExecution(id: string): Promise<SimpleActionResult> {
    const { error: err } = await supabase.from('task_executions').delete().eq('id', id);
    if (err) return { ok: false, error: friendlyError(err) };
    // Parent delete cascades children in the DB; mirror the subtree locally.
    const childrenByParent = new Map<string, string[]>();
    for (const e of executions) {
      if (!e.parent_execution_id) continue;
      const list = childrenByParent.get(e.parent_execution_id);
      if (list) list.push(e.id);
      else childrenByParent.set(e.parent_execution_id, [e.id]);
    }
    const removeIds = new Set<string>([id]);
    const stack = [id];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      for (const childId of childrenByParent.get(cur) ?? []) {
        if (removeIds.has(childId)) continue;
        removeIds.add(childId);
        stack.push(childId);
      }
    }
    setExecutions((prev) => prev.filter((e) => !removeIds.has(e.id)));
    track('task.execution.delete');
    return { ok: true };
  }

  return {
    executions,
    loading,
    error,
    reload: load,
    addExecution,
    finishExecution,
    updateExecution,
    removeExecution,
  };
}
