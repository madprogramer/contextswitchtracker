'use client';

import { useMemo, useState } from 'react';
import { LinkPicker } from '@/components/ui/LinkPicker';
import type { TaskExecution } from '@/features/executions/types';
import {
  createsDependencyCycle,
  dependencyEdgeState,
  dependencyScheduleWarnings,
  isTaskDependencyKind,
  taskDependencySummary,
  type DependencyEdgeState,
  type PrerequisiteState,
  type TaskDependency,
  type TaskDependencyKind,
} from '@/lib/utils/taskDependencies';
import type { Task } from '../types';

type Props = {
  task: Task;
  tasks: Task[];
  dependencies: TaskDependency[];
  executionsByTask: Map<string, TaskExecution[]>;
  onAdd: (
    taskId: string,
    dependsOnTaskId: string,
    kind?: TaskDependencyKind,
    note?: string | null,
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdate: (
    id: string,
    patch: { kind?: TaskDependencyKind; note?: string | null; waived?: boolean },
  ) => Promise<{ ok: boolean; error?: string }>;
  onRemove: (id: string) => Promise<{ ok: boolean; error?: string }>;
};

function stateLabel(entry: DependencyEdgeState): { text: string; className: string } {
  const state: PrerequisiteState = entry.state;
  const hard = entry.edge.kind === 'hard';
  if (state === 'waived') return { text: 'waived', className: 'bg-gray-100 text-gray-500' };
  if (state === 'satisfied') return { text: 'satisfied', className: 'bg-green-100 text-green-800' };
  if (state === 'failed') return { text: hard ? 'failed · does not satisfy' : 'failed (soft)', className: 'bg-red-100 text-red-700' };
  if (state === 'unavailable') return { text: hard ? 'archived/missing · does not satisfy' : 'archived/missing (soft)', className: 'bg-gray-200 text-gray-700' };
  return {
    text: hard ? 'waiting · blocking' : 'waiting (soft)',
    className: hard ? 'bg-amber-100 text-amber-800' : 'bg-blue-50 text-blue-700',
  };
}

function taskHref(task: { id: string; archived_at?: string | null }) {
  return task.archived_at ? `/outcomes#task-${encodeURIComponent(task.id)}` : `#task-${encodeURIComponent(task.id)}`;
}

function delegationLabel(executions: TaskExecution[] | undefined): { text: string; running: boolean } | null {
  if (!executions || executions.length === 0) return null;
  const running = executions.find((e) => e.status === 'running' && e.actor_type !== 'self');
  const any = running ?? executions.find((e) => e.actor_type !== 'self');
  if (!any) return null;
  const actor = any.actor_label?.trim() || (any.actor_type === 'person' ? 'person' : 'machine');
  return { text: `${any.actor_type === 'person' ? 'person' : 'machine'} · ${actor}`, running: Boolean(running) };
}

function DependencyEdgeRow({
  edge,
  direction,
  entry,
  other,
  executions,
  onUpdate,
  onRemove,
}: {
  edge: TaskDependency;
  direction: 'waiting-for' | 'blocks';
  entry: DependencyEdgeState;
  other: { id: string; title: string; archived_at?: string | null } | null;
  executions: TaskExecution[] | undefined;
  onUpdate: Props['onUpdate'];
  onRemove: Props['onRemove'];
}) {
  const [note, setNote] = useState(edge.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const badge = stateLabel(entry);
  const delegated = delegationLabel(executions);

  async function saveNote() {
    const trimmed = note.trim();
    if (trimmed === (edge.note ?? '')) return;
    const result = await onUpdate(edge.id, { note: trimmed || null });
    if (!result.ok) setError(result.error ?? 'Could not save note');
    else setError(null);
  }

  async function changeKind(kind: string) {
    if (!isTaskDependencyKind(kind)) return;
    const result = await onUpdate(edge.id, { kind });
    if (!result.ok) setError(result.error ?? 'Could not update dependency');
    else setError(null);
  }

  async function toggleWaived() {
    const result = await onUpdate(edge.id, { waived: !edge.waived_at });
    if (!result.ok) setError(result.error ?? 'Could not update waiver');
    else setError(null);
  }

  async function unlink() {
    const result = await onRemove(edge.id);
    if (!result.ok) setError(result.error ?? 'Could not unlink dependency');
  }

  return (
    <li className="rounded border border-gray-200 bg-white px-2 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-gray-500">{direction === 'waiting-for' ? 'Waiting for' : 'Blocks'}</span>
        {other ? (
          <a href={taskHref(other)} className="font-medium underline decoration-dotted" title={other.title}>
            {other.title}
          </a>
        ) : (
          <span className="italic text-gray-400">missing task</span>
        )}
        <span className={`rounded px-1.5 py-0.5 ${badge.className}`}>{badge.text}</span>
        {delegated && (
          <span
            className={`rounded px-1.5 py-0.5 ${delegated.running ? 'bg-blue-100 text-blue-800' : 'bg-gray-100 text-gray-600'}`}
            title={delegated.running ? 'Currently delegated / running' : 'Has delegated runs logged'}
          >
            {delegated.running ? 'running by ' : 'delegated to '}{delegated.text}
          </span>
        )}
        <select
          className="rounded border px-1 py-0.5 text-[11px]"
          value={edge.kind}
          onChange={(e) => void changeKind(e.target.value)}
          aria-label={`${direction === 'waiting-for' ? 'Prerequisite' : 'Dependent'} dependency kind`}
          title="Hard blocks readiness until the prerequisite is successfully completed; soft is advisory only"
        >
          <option value="hard">hard</option>
          <option value="soft">soft</option>
        </select>
        <button type="button" className="text-gray-600 underline hover:text-black" onClick={() => void toggleWaived()}>
          {edge.waived_at ? 'restore' : 'waive'}
        </button>
        <button type="button" className="text-red-600 underline hover:text-red-800" onClick={() => void unlink()}>
          unlink
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input
          className="min-w-[180px] flex-1 rounded border px-1.5 py-0.5 text-[11px]"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => void saveNote()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void saveNote();
            }
          }}
          placeholder="Dependency note (optional)"
          aria-label="Dependency note"
        />
        {edge.waived_at && (
          <span className="text-[11px] text-gray-400">waived {new Date(edge.waived_at).toLocaleString()}</span>
        )}
      </div>
      {error && <p className="mt-1 text-red-600">{error}</p>}
    </li>
  );
}

/**
 * Per-task precedence dependencies. Separate from decomposition (`parent_id`)
 * and goal links (`goal_tasks`). Blocked/ready state is derived; adding a
 * dependency never rewrites dates, outcomes or closed history.
 */
export function TaskDependencyPanel({
  task,
  tasks,
  dependencies,
  executionsByTask,
  onAdd,
  onUpdate,
  onRemove,
}: Props) {
  const [newKind, setNewKind] = useState<TaskDependencyKind>('hard');
  const [error, setError] = useState<string | null>(null);

  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const summary = useMemo(
    () => taskDependencySummary(task, dependencies, tasksById),
    [task, dependencies, tasksById],
  );
  const warnings = useMemo(
    () => dependencyScheduleWarnings(task, dependencies, tasksById),
    [task, dependencies, tasksById],
  );

  const outgoing = useMemo(
    () => dependencies.filter((edge) => edge.depends_on_task_id === task.id),
    [dependencies, task.id],
  );

  const prerequisiteCandidates = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.id !== task.id &&
          !t.archived_at &&
          !dependencies.some((d) => d.task_id === task.id && d.depends_on_task_id === t.id) &&
          !createsDependencyCycle(task.id, t.id, dependencies),
      ),
    [tasks, dependencies, task.id],
  );

  const dependentCandidates = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.id !== task.id &&
          !t.archived_at &&
          t.status !== 'COMPLETED' &&
          t.status !== 'CANCELLED' &&
          !dependencies.some((d) => d.task_id === t.id && d.depends_on_task_id === task.id) &&
          !createsDependencyCycle(t.id, task.id, dependencies),
      ),
    [tasks, dependencies, task.id],
  );

  function taskMeta(t: Task) {
    const parts = [t.status === 'IN-PROCESS' ? 'in process' : t.status === 'COMPLETED' ? 'completed' : t.status === 'CANCELLED' ? 'failed/cancelled' : 'open'];
    if (t.due_at) parts.push(`due ${new Date(t.due_at).toLocaleDateString()}`);
    return parts.join(' · ');
  }

  async function addIncoming(prerequisiteId: string) {
    const result = await onAdd(task.id, prerequisiteId, newKind);
    if (!result.ok) setError(result.error ?? 'Could not add dependency');
    else setError(null);
  }

  async function addOutgoing(dependentId: string) {
    const result = await onAdd(dependentId, task.id, newKind);
    if (!result.ok) setError(result.error ?? 'Could not add dependency');
    else setError(null);
  }

  const hasAny = summary.incoming.length > 0 || outgoing.length > 0;

  return (
    <div className="basis-full space-y-1.5 rounded border border-gray-200 bg-gray-50/70 p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-gray-700">Dependencies:</span>
        {summary.blocked && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
            blocked by {summary.blocking.length} hard prerequisite{summary.blocking.length === 1 ? '' : 's'}
          </span>
        )}
        {summary.ready && (
          <span className="rounded bg-green-100 px-1.5 py-0.5 text-green-800">ready</span>
        )}
        {summary.incoming.some((e) => e.active && e.edge.kind === 'soft' && e.state !== 'satisfied') && (
          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">soft advisory waiting</span>
        )}
        <label className="ml-auto flex items-center gap-1 text-gray-500">
          new edge
          <select
            className="rounded border px-1 py-0.5 text-[11px]"
            value={newKind}
            onChange={(e) => {
              if (isTaskDependencyKind(e.target.value)) setNewKind(e.target.value);
            }}
            aria-label="Kind for newly added dependencies"
          >
            <option value="hard">hard</option>
            <option value="soft">soft</option>
          </select>
        </label>
        <LinkPicker
          label="+ Waiting for"
          ariaLabel={`Add prerequisite task that “${task.title}” waits for`}
          placeholder="Search tasks that must finish first…"
          items={prerequisiteCandidates.map((t) => ({ id: t.id, label: t.title, meta: taskMeta(t) }))}
          onPick={addIncoming}
        />
        <LinkPicker
          label="+ Blocks"
          ariaLabel={`Add task that “${task.title}” blocks`}
          placeholder="Search tasks waiting on this one…"
          items={dependentCandidates.map((t) => ({ id: t.id, label: t.title, meta: taskMeta(t) }))}
          onPick={addOutgoing}
        />
      </div>

      {summary.blocked && (
        <p className="text-amber-900">
          Derived state only: this task is <strong>blocked</strong> until every hard prerequisite is successfully{' '}
          <code>COMPLETED</code> (and not archived). Failed, cancelled or archived prerequisites do not satisfy it —
          waive or unlink explicitly, or restore the prerequisite.
        </p>
      )}

      {warnings.length > 0 && (
        <ul className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-amber-900" role="note">
          {warnings.map((w) => (
            <li key={`${w.edgeId}:${w.message}`}>
              <p className="font-medium">{w.message}</p>
              <p className="text-amber-800">Suggestion: {w.suggestion}</p>
            </li>
          ))}
        </ul>
      )}

      {hasAny && (
        <ul className="space-y-1">
          {summary.incoming.map((entry) => (
            <DependencyEdgeRow
              key={entry.edge.id}
              edge={entry.edge}
              direction="waiting-for"
              entry={entry}
              other={entry.prerequisite}
              executions={executionsByTask.get(entry.edge.depends_on_task_id)}
              onUpdate={onUpdate}
              onRemove={onRemove}
            />
          ))}
          {outgoing.map((edge) => (
            <DependencyEdgeRow
              key={edge.id}
              edge={edge}
              direction="blocks"
              entry={dependencyEdgeState(edge, tasksById)}
              other={tasksById.get(edge.task_id) ?? null}
              executions={executionsByTask.get(edge.task_id)}
              onUpdate={onUpdate}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
      {!hasAny && (
        <p className="text-gray-500">
          No dependencies yet. Add who must finish first (<em>Waiting for</em>) or which tasks wait on this one
          (<em>Blocks</em>). Exported as RFC 9253 <code>RELATED-TO;RELTYPE=DEPENDS-ON</code> /{' '}
          <code>FINISHTOSTART</code>.
        </p>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </div>
  );
}
