'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { toLocalDateTimeInput, fromLocalDateTimeInput, formatDateTime } from '@/lib/utils/date';
import {
  EXECUTION_ACTOR_TYPES,
  EXECUTION_ORIGINS,
  EXECUTION_STATUS_COLORS,
  EXECUTION_STATUSES,
  buildExecutionTree,
  executionDurationMs,
  flattenExecutionTree,
  formatDuration,
  originLabel,
  statusLabel,
  summarizeExecutions,
  type ExecutionActorType,
  type ExecutionStatus,
} from '@/lib/utils/executions';
import type { TaskExecution } from '../types';
import type { ExecutionActionResult, SimpleActionResult } from '../types';
import type { ExecutionInput, ExecutionPatch } from '../hooks/useExecutions';

type Props = {
  taskId: string;
  taskTitle: string;
  executions: TaskExecution[];
  onAdd: (input: ExecutionInput) => Promise<ExecutionActionResult<TaskExecution>>;
  onFinish: (id: string, status?: ExecutionStatus) => Promise<ExecutionActionResult<TaskExecution>>;
  onUpdate: (id: string, patch: ExecutionPatch) => Promise<ExecutionActionResult<TaskExecution>>;
  onRemove: (id: string) => Promise<SimpleActionResult>;
  /** Open the run controls immediately (for example inside the Calendar task editor). */
  defaultExpanded?: boolean;
};

function actorBadge(e: Pick<TaskExecution, 'actor_type' | 'actor_label'>, origin?: string) {
  const label = e.actor_type === 'self'
    ? 'Me (own time)'
    : `${e.actor_type === 'person' ? 'Person' : 'Machine'}${e.actor_label ? ` · ${e.actor_label}` : ' (unlabeled)'}`;
  return (
    <span className={`rounded px-1.5 py-0.5 text-[11px] ${origin ?? 'bg-gray-100 text-gray-700'}`}>
      {label}
    </span>
  );
}

export function TaskExecutionPanel({ taskId, taskTitle, executions, onAdd, onFinish, onUpdate, onRemove, defaultExpanded = false }: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [tick, setTick] = useState(() => Date.now());
  const [formOpen, setFormOpen] = useState(false);
  const [formIntent, setFormIntent] = useState<'log' | 'delegated'>('log');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [actorType, setActorType] = useState<ExecutionActorType>('machine');
  const [actorLabel, setActorLabel] = useState('');
  const [parentId, setParentId] = useState('');
  const [origin, setOrigin] = useState<'internal' | 'external_request'>('internal');
  const [startValue, setStartValue] = useState(() => toLocalDateTimeInput(new Date().toISOString()));
  const [endValue, setEndValue] = useState('');
  const [endStatus, setEndStatus] = useState<'completed' | 'failed' | 'cancelled'>('completed');
  const [note, setNote] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [editStatus, setEditStatus] = useState<ExecutionStatus>('completed');

  const hasRunning = useMemo(() => executions.some((e) => e.status === 'running'), [executions]);
  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => setTick(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, [hasRunning]);

  const summary = useMemo(() => summarizeExecutions(executions, tick), [executions, tick]);
  const rows = useMemo(
    () => flattenExecutionTree(buildExecutionTree(executions)),
    [executions],
  );
  const parentCandidates = useMemo(
    () => rows.filter((node) => node.execution.actor_type !== 'self'),
    [rows],
  );

  function resetForm() {
    setActorType('machine');
    setActorLabel('');
    setParentId('');
    setOrigin('internal');
    setEndValue('');
    setEndStatus('completed');
    setNote('');
    setStartValue(toLocalDateTimeInput(new Date().toISOString()));
    setError(null);
  }

  function openRunForm(intent: 'log' | 'delegated') {
    resetForm();
    setFormIntent(intent);
    setFormOpen(true);
  }

  async function quickStartSelf() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await onAdd({
      task_id: taskId,
      actor_type: 'self',
      origin: 'internal',
      started_at: new Date().toISOString(),
      status: 'running',
    });
    setBusy(false);
    if (!result.ok) setError(result.error);
  }

  async function submitRun(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!startValue) { setError('Start time is required.'); return; }
    setBusy(true);
    setError(null);
    const started = fromLocalDateTimeInput(startValue);
    const ended = endValue ? fromLocalDateTimeInput(endValue) : null;
    const parent = actorType === 'self' ? null : parentId || null;
    const result = await onAdd({
      task_id: taskId,
      parent_execution_id: parent,
      origin: parent ? 'delegation' : actorType === 'self' ? 'internal' : origin,
      actor_type: actorType,
      actor_label: actorType === 'self' ? null : actorLabel,
      started_at: started,
      ended_at: ended,
      status: ended ? endStatus : 'running',
      note,
    });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    resetForm();
    setFormOpen(false);
  }

  function beginEdit(e: TaskExecution) {
    setEditingId(e.id);
    setEditLabel(e.actor_label ?? '');
    setEditNote(e.note ?? '');
    setEditStart(toLocalDateTimeInput(e.started_at));
    setEditEnd(e.ended_at ? toLocalDateTimeInput(e.ended_at) : '');
    setEditStatus(e.status);
    setError(null);
  }

  async function saveEdit(e: TaskExecution) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const status = editStatus;
    const ended = status === 'running' ? null : editEnd ? fromLocalDateTimeInput(editEnd) : null;
    const result = await onUpdate(e.id, {
      actor_label: e.actor_type === 'self' ? null : editLabel,
      note: editNote,
      started_at: editStart ? fromLocalDateTimeInput(editStart) : e.started_at,
      ended_at: ended,
      status,
    });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setEditingId(null);
  }

  async function finish(id: string, status: ExecutionStatus) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await onFinish(id, status);
    setBusy(false);
    if (!result.ok) setError(result.error);
  }

  async function remove(e: TaskExecution) {
    if (busy) return;
    const hasChildren = executions.some((x) => x.parent_execution_id === e.id);
    if (hasChildren && !window.confirm('Delete this run and all nested delegations under it?')) return;
    setBusy(true);
    setError(null);
    const result = await onRemove(e.id);
    setBusy(false);
    if (!result.ok) setError(result.error);
  }

  const summaryText = summary.count === 0
    ? 'No time logged'
    : [
        `own ${formatDuration(summary.ownMs)}`,
        `delegated ${formatDuration(summary.delegatedMs)}`,
        `wall ${formatDuration(summary.wallClockMs)}`,
      ].join(' · ');

  return (
    <div className="basis-full rounded border border-gray-200 bg-gray-50/60 px-2 py-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-gray-700">Time:</span>
        <span className={summary.count === 0 ? 'text-gray-400' : 'text-gray-700'}>{summaryText}</span>
        {summary.machineMs > 0 && <span className="text-gray-500">machine {formatDuration(summary.machineMs)}</span>}
        {summary.personMs > 0 && <span className="text-gray-500">people {formatDuration(summary.personMs)}</span>}
        {summary.runningCount > 0 && (
          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-blue-800">
            {summary.runningCount} running
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          title={`Time runs for ${taskTitle}`}
        >
          {expanded ? 'Hide runs' : summary.count === 0 ? 'Track time' : `Runs (${summary.count})`}
        </Button>
      </div>

      {expanded && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void quickStartSelf()}
              title="Start own working time right now (root self entry)"
            >
              Start own time
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => openRunForm('delegated')}
              title="Start delegated time now for a machine or person (label, parent and origin optional)"
            >
              Start delegated time
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => openRunForm('log')}
            >
              + Log / start a run
            </Button>
            <span className="text-[11px] text-gray-500">
              Own time stays separate from delegated runs. Never put secrets, prompts, commands or outputs in labels/notes.
            </span>
          </div>

          {error && <p className="rounded bg-red-50 px-2 py-1 text-red-700" role="alert">{error}</p>}

          {formOpen && (
            <form onSubmit={(e) => void submitRun(e)} className="space-y-2 rounded border bg-white p-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  Actor
                  <select
                    className="rounded border px-2 py-1 text-xs"
                    value={actorType}
                    onChange={(e) => {
                      const next = e.target.value as ExecutionActorType;
                      setActorType(next);
                      if (next === 'self') setParentId('');
                    }}
                  >
                    {EXECUTION_ACTOR_TYPES.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </label>
                {actorType !== 'self' && (
                  <label className="flex items-center gap-1">
                    Label
                    <input
                      className="rounded border px-2 py-1 text-xs"
                      value={actorLabel}
                      onChange={(e) => setActorLabel(e.target.value)}
                      placeholder="e.g. local-sh, remote-ai, Alice"
                      maxLength={80}
                      autoFocus={formIntent === 'delegated'}
                    />
                  </label>
                )}
                {actorType !== 'self' && (
                  <label className="flex items-center gap-1">
                    Parent delegation
                    <select
                      className="max-w-[220px] rounded border px-2 py-1 text-xs"
                      value={parentId}
                      onChange={(e) => setParentId(e.target.value)}
                    >
                      <option value="">None (root)</option>
                      {parentCandidates.map((node) => {
                        const p = node.execution;
                        return (
                          <option key={p.id} value={p.id}>
                            {'  '.repeat(Math.min(node.depth, 6))}
                            {p.actor_label?.trim() || (p.actor_type === 'person' ? 'person' : 'machine')} · {formatDuration(executionDurationMs(p, tick))} · {statusLabel(p.status)}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                )}
                {actorType !== 'self' && !parentId && (
                  <label className="flex items-center gap-1" title="Self-initiated = you started it yourself. Requested by someone above me = a boss, manager, parent, etc. asked you to do it.">
                    Initiated by
                    <select
                      className="rounded border px-2 py-1 text-xs"
                      value={origin}
                      onChange={(e) => setOrigin(e.target.value as 'internal' | 'external_request')}
                    >
                      {EXECUTION_ORIGINS.filter((o) => o.value !== 'delegation').map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  Start
                  <input type="datetime-local" className="rounded border px-2 py-1 text-xs" value={startValue} onChange={(e) => setStartValue(e.target.value)} required />
                </label>
                <label className="flex items-center gap-1">
                  End (optional)
                  <input type="datetime-local" className="rounded border px-2 py-1 text-xs" value={endValue} onChange={(e) => setEndValue(e.target.value)} />
                </label>
                {endValue && (
                  <label className="flex items-center gap-1">
                    Outcome
                    <select className="rounded border px-2 py-1 text-xs" value={endStatus} onChange={(e) => setEndStatus(e.target.value as 'completed' | 'failed' | 'cancelled')}>
                      <option value="completed">Completed</option>
                      <option value="failed">Failed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </label>
                )}
                <input className="min-w-[180px] flex-1 rounded border px-2 py-1 text-xs" placeholder="Optional note (no secrets/outputs)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                <Button type="submit" disabled={busy}>
                  {endValue
                    ? 'Add completed run'
                    : actorType === 'self'
                      ? 'Start own time'
                      : 'Start delegated time'}
                </Button>
                <Button type="button" variant="ghost" onClick={() => { setFormOpen(false); resetForm(); }}>Cancel</Button>
              </div>
              <p className="text-[11px] text-gray-500">
                Leave End empty to start a live timer; stop it below. <strong>Initiated by</strong> applies to root runs:{' '}
                <em>Self-initiated</em> = you started it yourself; <em>Requested by someone above me</em> = a boss,
                manager, parent, etc. asked you. A parent turns this into a delegated child.
              </p>
            </form>
          )}

          {rows.length === 0 ? (
            <p className="text-gray-400">No runs recorded for this task yet.</p>
          ) : (
            <ul className="space-y-1">
              {rows.map(({ execution: e, depth }) => {
                const isEditing = editingId === e.id;
                const duration = executionDurationMs(e, tick);
                return (
                  <li
                    key={e.id}
                    className={`rounded border bg-white px-2 py-1.5 ${e.status === 'running' ? 'border-blue-300' : ''}`}
                    style={{ marginLeft: Math.min(depth, 8) * 16 }}
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {e.actor_type !== 'self' && (
                            <label className="flex items-center gap-1">
                              Label
                              <input className="rounded border px-2 py-1 text-xs" value={editLabel} onChange={(ev) => setEditLabel(ev.target.value)} maxLength={80} />
                            </label>
                          )}
                          <label className="flex items-center gap-1">
                            Start
                            <input type="datetime-local" className="rounded border px-2 py-1 text-xs" value={editStart} onChange={(ev) => setEditStart(ev.target.value)} />
                          </label>
                          <label className="flex items-center gap-1">
                            Status
                            <select
                              className="rounded border px-2 py-1 text-xs"
                              value={editStatus}
                              onChange={(ev) => setEditStatus(ev.target.value as ExecutionStatus)}
                            >
                              {EXECUTION_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                            </select>
                          </label>
                          {editStatus !== 'running' && (
                            <label className="flex items-center gap-1">
                              End
                              <input type="datetime-local" className="rounded border px-2 py-1 text-xs" value={editEnd} onChange={(ev) => setEditEnd(ev.target.value)} />
                            </label>
                          )}
                        </div>
                        <input className="w-full rounded border px-2 py-1 text-xs" placeholder="Note" value={editNote} onChange={(ev) => setEditNote(ev.target.value)} maxLength={2000} />
                        <div className="flex gap-2">
                          <Button type="button" disabled={busy} onClick={() => void saveEdit(e)}>Save</Button>
                          <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {depth > 0 && <span className="text-gray-400" aria-hidden>↳</span>}
                        {actorBadge(e)}
                        <span className={`rounded border px-1.5 py-0.5 text-[11px] ${EXECUTION_STATUS_COLORS[e.status]}`}>
                          {statusLabel(e.status)}
                        </span>
                        <span className="font-medium tabular-nums" title="derived from started_at/ended_at">
                          {formatDuration(duration)}
                        </span>
                        <span className="text-[11px] text-gray-500">
                          {formatDateTime(e.started_at)}
                          {e.ended_at ? ` → ${formatDateTime(e.ended_at)}` : ' → now'}
                        </span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600">
                          {originLabel(e.origin)}
                        </span>
                        <span className="text-[11px] text-gray-400">{e.source}</span>
                        {e.external_id && <span className="font-mono text-[11px] text-gray-400" title="external id">ext:{e.external_id}</span>}
                        {e.status === 'running' && (
                          <span className="flex flex-wrap items-center gap-1">
                            <Button type="button" variant="ghost" disabled={busy} onClick={() => void finish(e.id, 'completed')}>stop ✓</Button>
                            <Button type="button" variant="ghost" disabled={busy} onClick={() => void finish(e.id, 'failed')}>fail</Button>
                            <Button type="button" variant="ghost" disabled={busy} onClick={() => void finish(e.id, 'cancelled')}>cancel</Button>
                          </span>
                        )}
                        {e.note && <span className="basis-full whitespace-pre-wrap break-words text-[11px] text-gray-600">{e.note}</span>}
                        <span className="ml-auto flex flex-wrap gap-1">
                          <Button type="button" variant="ghost" onClick={() => beginEdit(e)}>edit</Button>
                          <Button type="button" variant="danger" disabled={busy} onClick={() => void remove(e)}>delete</Button>
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
