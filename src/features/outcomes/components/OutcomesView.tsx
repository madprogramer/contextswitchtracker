'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { useTasks } from '@/features/tasks/hooks/useTasks';
import { useTags } from '@/features/tags/hooks/useTags';
import { useAttachments } from '@/features/attachments/hooks/useAttachments';
import { usePageView } from '@/features/telemetry/usePageView';
import { track } from '@/lib/telemetry/client';
import { inferCategoryTagMatrix, rollupOutcomesByTag, tagIdsForList } from '@/lib/utils/categoryMatrix';
import { summarizeCapacity } from '@/features/tasks/taskOutcomes';
import { insertCalendarEvent } from '@/features/calendar/api';
import { taskMilestones } from '@/features/tasks/taskMilestones';
import { OutcomeNoteEditor } from '@/features/tasks/components/OutcomeNoteEditor';
import type { Task } from '@/features/tasks/types';

type ProvenanceEvent = { id: string; title: string; occurred_at: string; source_task_id: string | null };
type EventTagLink = { event_id: string; tag_id: string };

function fmt(date: string | null | undefined) {
  if (!date) return '—';
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

/**
 * Archive / outcomes view:
 * - durable success/failure/capacity summary from append-only `task_outcomes`
 * - optional closure notes (task-outcome metadata) + explicit "record as evidence"
 * - inferred category ↔ timeline-tag rollups (no manual matrix editor)
 * - archived/converted tasks with provenance, restore, and explicit hard delete
 */
export function OutcomesView() {
  usePageView('page.outcomes');
  const supabase = createClient();
  const { tasks, lists, outcomes, loading, updateTask, setTaskArchived, removeTask, reload, loadOutcomes } = useTasks();
  const { tags } = useTags();
  const attachments = useAttachments();
  const [eventTags, setEventTags] = useState<EventTagLink[]>([]);
  const [events, setEvents] = useState<ProvenanceEvent[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [evidenceTitle, setEvidenceTitle] = useState('');
  const [evidenceNotes, setEvidenceNotes] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(null);
  const handledHashRef = useRef<string | null>(null);

  const loadProvenance = useCallback(async () => {
    const [{ data: et }, { data: ev }] = await Promise.all([
      supabase.from('event_tags').select('event_id,tag_id').limit(5000),
      supabase.from('events').select('id,title,occurred_at,source_task_id').order('occurred_at', { ascending: false }).limit(2000),
    ]);
    setEventTags((et ?? []) as EventTagLink[]);
    setEvents((ev ?? []) as ProvenanceEvent[]);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial provenance fetch after mount
    void loadProvenance();
  }, [loadProvenance]);

  // Jump to an archived task linked from another view (/outcomes#task-<id>).
  useEffect(() => {
    if (loading) return;
    const hash = window.location.hash;
    if (!hash.startsWith('#task-') || handledHashRef.current === hash) return;
    handledHashRef.current = hash;
    const id = decodeURIComponent(hash.slice('#task-'.length));
    if (!tasks.some((t) => t.id === id)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- respond to incoming deep-link hash
    setHighlightTaskId(id);
    const raf = requestAnimationFrame(() => {
      document.getElementById(`task-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    const timer = window.setTimeout(() => setHighlightTaskId(null), 2400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [loading, tasks]);

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const listName = useMemo(() => {
    const map = new Map(lists.map((l) => [l.id, l.name]));
    return (id: string | null | undefined) => (id ? map.get(id) ?? 'list' : null);
  }, [lists]);

  const matrix = useMemo(
    () => inferCategoryTagMatrix(
      tags.map((t) => ({ id: t.id, name: t.name, category: t.category })),
      lists.map((l) => ({ id: l.id, name: l.name })),
      tasks.map((t) => ({ list_id: t.list_id, source_event_id: t.source_event_id })),
      eventTags.map((l) => ({ event_id: l.event_id, tag_id: l.tag_id })),
    ),
    [tags, lists, tasks, eventTags],
  );

  const summary = useMemo(() => summarizeCapacity(outcomes, new Date(), 30), [outcomes]);
  const tagRollup = useMemo(
    () => rollupOutcomesByTag(
      outcomes.map((o) => ({ listId: o.task_id ? taskById.get(o.task_id)?.list_id ?? null : null, outcome: o.outcome })),
      matrix,
      tags.map((t) => ({ id: t.id, name: t.name, category: t.category })),
    ),
    [outcomes, taskById, matrix, tags],
  );
  const archived = useMemo(() => tasks.filter((t) => t.archived_at), [tasks]);
  const eventsByTask = useMemo(() => {
    const map = new Map<string, ProvenanceEvent[]>();
    for (const e of events) {
      if (!e.source_task_id) continue;
      (map.get(e.source_task_id) ?? map.set(e.source_task_id, []).get(e.source_task_id)!).push(e);
    }
    return map;
  }, [events]);

  const recentOutcomes = outcomes.slice(0, 100);

  function startRecordingEvidence(outcome: { id?: string; task_id?: string; outcome: 'success' | 'failed'; closed_at: string; note?: string | null }) {
    const key = outcome.id ?? `${outcome.task_id}-${outcome.closed_at}`;
    const task = outcome.task_id ? taskById.get(outcome.task_id) : undefined;
    const title = task ? `Outcome: ${task.title}` : 'Task outcome';
    setRecordingKey(key);
    setEvidenceTitle(title);
    setEvidenceNotes(outcome.note?.trim() || `${outcome.outcome === 'success' ? 'Succeeded' : 'Failed'} on ${new Date(outcome.closed_at).toLocaleString()}`);
    setNotice(null);
    setError(null);
  }

  async function saveEvidence(outcome: { task_id?: string; outcome: 'success' | 'failed'; closed_at: string; note?: string | null }) {
    if (!evidenceTitle.trim()) { setError('Add an evidence title.'); return; }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setError('Not signed in.'); return; }
    const task = outcome.task_id ? taskById.get(outcome.task_id) : undefined;
    const { data: created, error: insertErr } = await insertCalendarEvent(supabase, userData.user.id, {
      title: evidenceTitle.trim(),
      notes: evidenceNotes.trim() || null,
      kind: 'log',
      occurred_at: outcome.closed_at,
      privacy: task?.privacy ?? 'full',
      source_task_id: task?.id ?? null,
    });
    if (insertErr || !created) {
      setError(insertErr?.message ?? 'Could not record Timeline evidence.');
      return;
    }
    const eventId = (created as { id: string }).id;
    const tagIds = tagIdsForList(task?.list_id, matrix);
    if (tagIds.length > 0) {
      const { error: tagErr } = await supabase
        .from('event_tags')
        .insert(tagIds.map((tag_id) => ({ event_id: eventId, tag_id })));
      if (tagErr) setError(`Evidence recorded, but inferred tags could not be attached: ${tagErr.message}`);
    }
    await loadProvenance();
    track('task.outcome.record_evidence');
    setNotice('Recorded explicitly as a Timeline log event (with inferred tags). It was not auto-created.');
    setRecordingKey(null);
  }

  async function restore(task: Task) {
    setBusyKey(task.id);
    const res = await setTaskArchived(task.id, false);
    setBusyKey(null);
    if (!res) { setError('Could not restore task.'); return; }
    track('task.outcome.restore');
    setNotice(`Restored “${task.title}” to active Tasks.`);
  }

  async function hardDelete(task: Task) {
    if (confirmDeleteId !== task.id) { setConfirmDeleteId(task.id); return; }
    setBusyKey(task.id);
    const errs = await attachments.removeForEntity({ type: 'task', id: task.id });
    if (errs.length > 0) {
      setBusyKey(null);
      setError(`Attachments could not be deleted: ${errs.join(' · ')}`);
      return;
    }
    await removeTask(task.id);
    await loadOutcomes();
    setBusyKey(null);
    setConfirmDeleteId(null);
    track('task.outcome.hard_delete');
    setNotice(`Permanently deleted “${task.title}” and its outcome history.`);
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Outcomes &amp; capacity</h1>
        <p className="text-sm text-gray-500">
          Successful and failed closures are durable evidence of execution capacity. History comes from the append-only
          outcome ledger, so it survives re-opens, later edits and archive. Archive is not delete: archived/converted
          items stay recoverable here; hard delete is explicit and removes outcome history.
        </p>
      </div>

      {(error || attachments.error || notice) && (
        <div className={`rounded border p-2 text-xs ${error ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`} role="status">
          {error && <p>{error}</p>}
          {attachments.error && <p>{attachments.error}</p>}
          {notice && !error && <p>{notice}</p>}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded border p-3">
          <p className="text-xs text-gray-500">Durable outcomes</p>
          <p className="text-2xl font-semibold">{summary.total}</p>
          <p className="text-xs text-gray-500">{summary.success} success · {summary.failed} failed</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-xs text-gray-500">Success rate</p>
          <p className="text-2xl font-semibold">{summary.successRate == null ? '—' : `${Math.round(summary.successRate * 100)}%`}</p>
          <p className="text-xs text-gray-500">All recorded closures</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-xs text-gray-500">Last 30 days</p>
          <p className="text-2xl font-semibold">{summary.recentTotal}</p>
          <p className="text-xs text-gray-500">{summary.recentSuccess} success · {summary.recentFailed} failed</p>
        </div>
        <div className="rounded border p-3">
          <p className="text-xs text-gray-500">Archived / converted</p>
          <p className="text-2xl font-semibold">{archived.length}</p>
          <p className="text-xs text-gray-500">Restorable; not deleted</p>
        </div>
      </section>

      <section className="rounded border p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-medium">Outcome history</h2>
            <p className="text-xs text-gray-500">
              Closure/learning notes are optional task-outcome metadata — never required to complete/fail, never an automatic
              Timeline entry. Record one explicitly as evidence when it is resume-worthy.
            </p>
          </div>
          <Button type="button" variant="ghost" onClick={() => void reload()}>Refresh</Button>
        </div>
        {recentOutcomes.length === 0 && <p className="text-sm text-gray-500">No recorded outcomes yet.</p>}
        <ul className="space-y-2">
          {recentOutcomes.map((o) => {
            const key = o.id ?? `${o.task_id}-${o.closed_at}`;
            const task = o.task_id ? taskById.get(o.task_id) : undefined;
            const provenance = task ? eventsByTask.get(task.id) ?? [] : [];
            const linkedEvent = task?.source_event_id ? events.find((e) => e.id === task.source_event_id) : undefined;
            const rowNote = o.note?.trim();
            const milestones = task ? taskMilestones({
              created_at: task.created_at, dtstart_at: task.dtstart_at, status: task.status,
              completed_at: task.completed_at, closed_at: task.closed_at, updated_at: task.updated_at,
            }) : [];
            return (
              <li key={key} className="rounded border p-2 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-1.5 py-0.5 text-xs ${o.outcome === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                    {o.outcome === 'success' ? 'success' : 'failed'}
                  </span>
                  <span className="font-medium break-words">{task?.title ?? '(task deleted)'}</span>
                  <span className="text-xs text-gray-500">{fmt(o.closed_at)}</span>
                  {task && listName(task.list_id) && <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{listName(task.list_id)}</span>}
                  {task?.archived_at && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">archived</span>}
                  {linkedEvent && <span className="text-xs text-gray-500">from event: {linkedEvent.title}</span>}
                  {provenance.map((e) => (
                    <span key={e.id} className="text-xs text-gray-500">→ event: {e.title}</span>
                  ))}
                </div>
                {rowNote && <p className="text-xs text-gray-600 whitespace-pre-wrap">note: {rowNote}</p>}
                {milestones.length > 0 && <p className="text-[11px] text-gray-400">milestones: {milestones.map((m) => `${m.label} ${new Date(m.at).toLocaleDateString()}`).join(' · ')}</p>}
                {task && (task.status === 'COMPLETED' || task.status === 'CANCELLED') && (
                  <OutcomeNoteEditor
                    key={`${task.id}:${task.outcome_note ?? ''}`}
                    initialNote={task.outcome_note}
                    onSave={async (note) => {
                      const saved = await updateTask(task.id, { outcome_note: note });
                      if (!saved) throw new Error('save failed');
                      track('task.outcome.note');
                    }}
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => startRecordingEvidence(o)}
                    disabled={!task}
                    title="Explicitly create a Timeline log event from this outcome/learning note (not automatic)"
                  >
                    Record as Timeline evidence
                  </Button>
                  {task && <Link href="/timeline" className="text-xs underline">Open Timeline</Link>}
                </div>
                {recordingKey === key && (
                  <div className="mt-1 space-y-1 rounded bg-gray-50 p-2">
                    <input
                      className="w-full rounded border px-2 py-1 text-sm"
                      value={evidenceTitle}
                      onChange={(e) => setEvidenceTitle(e.target.value)}
                      aria-label="Evidence title"
                    />
                    <textarea
                      className="w-full rounded border px-2 py-1 text-sm"
                      rows={2}
                      value={evidenceNotes}
                      onChange={(e) => setEvidenceNotes(e.target.value)}
                      aria-label="Evidence notes"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" onClick={() => task && void saveEvidence(o)} disabled={!task}>Record evidence</Button>
                      <Button type="button" variant="ghost" onClick={() => setRecordingKey(null)}>Cancel</Button>
                      <span className="text-xs text-gray-500">
                        Privacy follows the task; inferred list tags are attached.
                      </span>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded border p-3 space-y-2">
        <div>
          <h2 className="font-medium">Inferred category ↔ timeline tag rollups</h2>
          <p className="text-xs text-gray-500">
            Tasks keep one category/list; timeline evidence keeps many tags. Mapping is inferred from name/category
            overlap and linked task↔event provenance — no manual matrix. Outcomes below are secondary context, not timeline activity.
          </p>
        </div>
        {tagRollup.length === 0 && <p className="text-sm text-gray-500">No inferred tag rollups yet (add linked tasks or matching list/tag names).</p>}
        {tagRollup.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs text-gray-500">
                <th className="py-1">Timeline tag</th>
                <th className="py-1">Success</th>
                <th className="py-1">Failed</th>
                <th className="py-1">Total</th>
              </tr>
            </thead>
            <tbody>
              {tagRollup.map((r) => (
                <tr key={r.tagId} className="border-t">
                  <td className="py-1">{r.tagName}</td>
                  <td className="py-1 text-emerald-700">{r.success}</td>
                  <td className="py-1 text-red-700">{r.failed}</td>
                  <td className="py-1">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {lists.length > 0 && Object.keys(matrix.listToTags).length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-gray-600">Inferred list → tag links</summary>
            <ul className="mt-1 space-y-1">
              {lists.map((l) => {
                const related = matrix.listToTags[l.id] ?? [];
                if (related.length === 0) return null;
                const names = related.map((id) => tags.find((t) => t.id === id)?.name).filter(Boolean);
                return <li key={l.id}><span className="font-medium">{l.name}</span> ↔ {names.join(', ')}</li>;
              })}
            </ul>
          </details>
        )}
      </section>

      <section className="rounded border p-3 space-y-2">
        <div>
          <h2 className="font-medium">Archived &amp; converted tasks ({archived.length})</h2>
          <p className="text-xs text-gray-500">
            Hidden from active task lists, Calendar queries and feeds, but storage keeps the task, provenance and outcome
            history. Restore returns it to active lists; hard delete permanently removes the task, attachments and all outcome rows.
          </p>
        </div>
        {archived.length === 0 && <p className="text-sm text-gray-500">Nothing archived.</p>}
        <ul className="space-y-2">
          {archived.map((task) => {
            const linked = eventsByTask.get(task.id) ?? [];
            const sourceEvent = task.source_event_id ? events.find((e) => e.id === task.source_event_id) : undefined;
            return (
              <li
                key={task.id}
                id={`task-${task.id}`}
                className={`scroll-mt-4 rounded border p-2 space-y-1 text-sm ${highlightTaskId === task.id ? 'ring-2 ring-amber-400 ring-offset-1' : ''}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">{task.title}</span>
                  <span className="text-xs text-gray-500">archived {fmt(task.archived_at)}</span>
                  <span className={`rounded px-1.5 py-0.5 text-xs ${task.status === 'COMPLETED' ? 'bg-emerald-100 text-emerald-800' : task.status === 'CANCELLED' ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-700'}`}>
                    {task.status === 'COMPLETED' ? 'completed' : task.status === 'CANCELLED' ? 'failed' : task.status.toLowerCase()}
                  </span>
                  {task.closed_at && <span className="text-xs text-gray-500">closed {fmt(task.closed_at)}</span>}
                  {linked.map((e) => <span key={e.id} className="text-xs text-gray-600">→ event: {e.title}</span>)}
                  {sourceEvent && <span className="text-xs text-gray-600">from event: {sourceEvent.title}</span>}
                </div>
                {task.outcome_note?.trim() && <p className="text-xs text-gray-600 whitespace-pre-wrap">note: {task.outcome_note}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="ghost" onClick={() => void restore(task)} disabled={busyKey === task.id}>Restore to active</Button>
                  <Button
                    type="button"
                    variant={confirmDeleteId === task.id ? 'danger' : 'ghost'}
                    onClick={() => void hardDelete(task)}
                    disabled={busyKey === task.id}
                    title="Permanently delete task, attachments and outcome history"
                  >
                    {confirmDeleteId === task.id ? 'Click again to permanently delete (removes outcome history)' : 'Hard delete…'}
                  </Button>
                  {confirmDeleteId === task.id && (
                    <Button type="button" variant="ghost" onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="text-xs text-gray-500">
        <Link href="/tasks" className="underline">Tasks</Link> · <Link href="/calendar" className="underline">Calendar</Link> ·{' '}
        <Link href="/timeline" className="underline">Timeline</Link> · <Link href="/guide#outcomes" className="underline">Guide</Link>
      </p>
    </div>
  );
}
