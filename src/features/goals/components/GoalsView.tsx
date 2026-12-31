'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Textarea, DateRangeButtons, LinkPicker } from '@/components/ui';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { today, type DateRange } from '@/lib/utils/date';
import { goalLifecycleStatus, taskLifecycleStatus } from '@/lib/utils/lifecycle';
import type { Goal } from '../types';
import type { GoalLineage } from '../lineage';
import { useGoals, derivedStatus } from '../hooks/useGoals';
import { collapseGoalLineages, type CollapsedGoalCard } from '../lineage';
import { orderIndexForDate, orderedIdsForDate } from '../order';
import { usePageView } from '@/features/telemetry/usePageView';
import { AttachmentSection } from '@/features/attachments/components/AttachmentSection';
import { StagedFilesPicker } from '@/features/attachments/components/StagedFilesPicker';
import { useAttachments } from '@/features/attachments/hooks/useAttachments';

const DRAG_THRESHOLD_PX = 5;
const DROP_HYSTERESIS_PX = 8;
const AUTOSCROLL_EDGE_PX = 72;
const AUTOSCROLL_MAX_PX = 18;

type DragState = {
  id: string;
  date: string;
  pointerId: number;
  startIndex: number;
  overIndex: number;
  startY: number;
  clientY: number;
  grabOffsetY: number;
  height: number;
  active: boolean;
};

export function GoalsView() {
  usePageView('page.goals');
  const [range, setRange] = useState<DateRange>('today');
  const {
    goals,
    allGoals,
    tasks,
    links,
    loading,
    error,
    title,
    setTitle,
    criterion,
    setCriterion,
    notes,
    setNotes,
    addGoal,
    reorderGoal,
    reordering,
    setStatus,
    updateGoal,
    linkGoalToTask,
    unlinkGoalFromTask,
    convertGoalToTask,
    carryOver,
    discardGoal,
    carryOverSelected,
    remove,
    yesterdayPending,
    selectedCarry,
    setSelectedCarry,
  } = useGoals(range);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCriterion, setEditCriterion] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const attachments = useAttachments();
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string[]>([]);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const cards = useMemo(() => collapseGoalLineages(allGoals, goals), [allGoals, goals]);
  const groups = useMemo(() => {
    const out: Array<{ date: string; cards: CollapsedGoalCard<Goal>[] }> = [];
    for (const card of cards) {
      const last = out[out.length - 1];
      if (last && last.date === card.goal.date) last.cards.push(card);
      else out.push({ date: card.goal.date, cards: [card] });
    }
    return out;
  }, [cards]);
  const multiDay = groups.length > 1;

  const [dragging, setDragging] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const goalsRef = useRef(goals);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const pendingFocusId = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    goalsRef.current = goals;
  }, [goals]);

  useEffect(() => {
    const id = pendingFocusId.current;
    if (!id) return;
    const el = rowRefs.current.get(id);
    if (el) {
      el.focus({ preventScroll: true });
      pendingFocusId.current = null;
    }
  }, [goals]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  function stopAutoScroll() {
    if (scrollRafRef.current != null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  }

  /**
   * Which slot (0..n-1) the dragged row's centre points at inside its date.
   * Skips the dragged row and applies a small hysteresis so the indicator
   * does not flicker when a finger hovers over a row midpoint.
   */
  function computeOverIndex(state: DragState): number {
    const ids = orderedIdsForDate(goalsRef.current, state.date);
    const center = state.clientY - state.grabOffsetY + state.height / 2;
    let target = 0;
    let slot = 0;
    for (const id of ids) {
      if (id === state.id) continue;
      const el = rowRefs.current.get(id);
      if (!el) {
        slot += 1;
        continue;
      }
      const rect = el.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      const passed =
        slot < state.overIndex
          ? center > mid - DROP_HYSTERESIS_PX
          : center > mid + DROP_HYSTERESIS_PX;
      if (passed) target += 1;
      slot += 1;
    }
    return Math.max(0, Math.min(ids.length - 1, target));
  }

  function startAutoScroll() {
    if (scrollRafRef.current != null) return;
    const step = () => {
      const current = dragRef.current;
      if (!current || !current.active) {
        scrollRafRef.current = null;
        return;
      }
      const viewportHeight = window.innerHeight;
      let dy = 0;
      if (current.clientY < AUTOSCROLL_EDGE_PX) {
        const ratio = (AUTOSCROLL_EDGE_PX - current.clientY) / AUTOSCROLL_EDGE_PX;
        dy = -Math.max(2, Math.min(AUTOSCROLL_MAX_PX, Math.ceil(ratio * AUTOSCROLL_MAX_PX)));
      } else if (current.clientY > viewportHeight - AUTOSCROLL_EDGE_PX) {
        const ratio = (current.clientY - (viewportHeight - AUTOSCROLL_EDGE_PX)) / AUTOSCROLL_EDGE_PX;
        dy = Math.max(2, Math.min(AUTOSCROLL_MAX_PX, Math.ceil(ratio * AUTOSCROLL_MAX_PX)));
      }
      if (dy !== 0) {
        window.scrollBy(0, dy);
        const overIndex = computeOverIndex(current);
        if (overIndex !== current.overIndex) {
          const next = { ...current, overIndex };
          dragRef.current = next;
          setDragging(next);
        }
      }
      scrollRafRef.current = requestAnimationFrame(step);
    };
    scrollRafRef.current = requestAnimationFrame(step);
  }

  function handleDragMove(e: PointerEvent) {
    const current = dragRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    const active = current.active || Math.abs(e.clientY - current.startY) > DRAG_THRESHOLD_PX;
    const next: DragState = {
      ...current,
      clientY: e.clientY,
      active,
      overIndex: active ? computeOverIndex({ ...current, clientY: e.clientY }) : current.overIndex,
    };
    dragRef.current = next;
    if (next.active !== current.active || next.overIndex !== current.overIndex) {
      setDragging(next);
    }
    if (next.active && !current.active) startAutoScroll();
  }

  function finishDrag(pointerId: number, cancelled: boolean, clientY?: number) {
    const current = dragRef.current;
    if (!current || current.pointerId !== pointerId) return;
    dragRef.current = null;
    setDragging(null);
    stopAutoScroll();
    dragCleanupRef.current?.();
    dragCleanupRef.current = null;
    const movedEnough =
      current.active || (clientY != null && Math.abs(clientY - current.startY) > DRAG_THRESHOLD_PX);
    if (cancelled || !movedEnough) return;

    const finalState = clientY == null ? current : { ...current, clientY };
    const overIndex = computeOverIndex(finalState);
    if (overIndex === current.startIndex) return;

    const goal = goalsRef.current.find((g) => g.id === current.id);
    if (!goal) return;
    const dayCount = orderedIdsForDate(goalsRef.current, current.date).length;
    void moveTo(goal, overIndex, dayCount);
  }

  function beginDrag(e: React.PointerEvent<HTMLButtonElement>, goal: Goal, index: number) {
    if (reordering || dragRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();

    const rowEl = e.currentTarget.closest('li') ?? e.currentTarget;
    const rect = rowEl.getBoundingClientRect();
    const initial: DragState = {
      id: goal.id,
      date: goal.date,
      pointerId: e.pointerId,
      startIndex: index,
      overIndex: index,
      startY: e.clientY,
      clientY: e.clientY,
      grabOffsetY: e.clientY - rect.top,
      height: rect.height,
      active: false,
    };
    dragRef.current = initial;
    setDragging(initial);

    // Window listeners + `touch-action: none` on the handle work on iOS Safari
    // where pointer capture can be unreliable; they also let the drag continue
    // outside the small handle and while auto-scrolling.
    const pointerId = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      ev.preventDefault();
      handleDragMove(ev);
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      finishDrag(pointerId, false, ev.clientY);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      finishDrag(pointerId, true);
    };
    const onBlur = () => finishDrag(pointerId, true);

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onBlur);
    dragCleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onBlur);
    };
  }

  async function moveTo(goal: Goal, targetIndex: number, dayCount: number) {
    const fromIndex = orderIndexForDate(goalsRef.current, goal.id);
    if (fromIndex < 0 || targetIndex < 0 || targetIndex >= dayCount || targetIndex === fromIndex) return;
    pendingFocusId.current = goal.id;
    const ok = await reorderGoal(goal.id, targetIndex);
    if (ok) {
      setAnnouncement(`${goal.title} moved to position ${targetIndex + 1} of ${dayCount}.`);
    } else {
      setAnnouncement(`Could not move ${goal.title}.`);
    }
  }

  async function handleAddGoal(e: React.FormEvent) {
    const created = await addGoal(e);
    if (created && stagedFiles.length > 0) {
      const errs = await attachments.uploadMany({ type: 'goal', id: created.id }, stagedFiles);
      setStagedFiles([]);
      setAttachmentNotice(errs);
    }
  }

  async function removeGoalWithAttachments(id: string) {
    const errs = await attachments.removeForEntity({ type: 'goal', id });
    if (errs.length > 0) {
      setAttachmentNotice(errs);
      return;
    }
    await remove(id);
  }

  function startEdit(g: Goal) {
    setEditingId(g.id);
    setEditTitle(g.title);
    setEditDate(g.date);
    setEditCriterion(g.criterion ?? '');
    setEditNotes(g.notes ?? '');
  }

  async function saveEdit(id: string) {
    await updateGoal(id, {
      title: editTitle.trim(),
      date: editDate,
      criterion: editCriterion.trim() || null,
      notes: editNotes.trim() || null,
    });
    setEditingId(null);
  }

  function toggleCarry(id: string) {
    const next = new Set(selectedCarry);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedCarry(next);
  }

  async function handleCarrySelected() {
    const selected = yesterdayPending.filter((g) => selectedCarry.has(g.id));
    await carryOverSelected(selected);
  }

  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  function linkedTaskIds(lineage: GoalLineage<Goal>): string[] {
    const versionIds = new Set(lineage.versions.map((v) => v.id));
    return [...new Set(links.filter((l) => versionIds.has(l.goal_id)).map((l) => l.task_id))];
  }

  async function handleConvertGoal(goal: Goal) {
    if (convertingId) return;
    setConvertingId(goal.id);
    const task = await convertGoalToTask(goal);
    if (task) {
      const errs = await attachments.copyForEntity({ type: 'goal', id: goal.id }, { type: 'task', id: task.id });
      if (errs.length > 0) setAttachmentNotice(errs);
      setAnnouncement(`Converted ${goal.title} to a linked task.`);
    }
    setConvertingId(null);
  }

  if (loading) return <p>Loading…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-2xl font-semibold">Goals</h1>
        <DateRangeButtons value={range} onChange={setRange} />
      </div>

      {error && (
        <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          {error} — have you run <code>supabase db push</code> to apply the new migration?
        </div>
      )}

      {(attachments.error || attachmentNotice.length > 0) && (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" role="alert">
          {attachments.error && <p>{attachments.error}</p>}
          {attachmentNotice.map((notice, i) => <p key={i}>{notice}</p>)}
        </div>
      )}

      <div aria-live="polite" className="sr-only">{announcement}</div>

      {yesterdayPending.length > 0 && (
        <div className="rounded border border-orange-300 bg-orange-50 p-3 space-y-2">
          <p className="text-sm font-medium">
            Carry over incomplete goals from yesterday:
          </p>
          <ul className="space-y-1">
            {yesterdayPending.map((g) => (
              <li key={g.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedCarry.has(g.id)}
                  onChange={() => toggleCarry(g.id)}
                />
                <span>{g.title}</span>
                <Button type="button" variant="ghost" className="ml-auto" onClick={() => discardGoal(g)}>
                  Discard
                </Button>
              </li>
            ))}
          </ul>
          <Button type="button" onClick={handleCarrySelected} disabled={selectedCarry.size === 0}>
            Carry over selected ({selectedCarry.size})
          </Button>
        </div>
      )}

      <form onSubmit={(e) => void handleAddGoal(e)} className="space-y-2 rounded border p-3">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New goal (concrete & actionable)"
        />
        <Textarea
          value={criterion}
          onChange={(e) => setCriterion(e.target.value)}
          placeholder="Done when… (falsifiable criterion, optional)"
          rows={2}
        />
        <Textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (optional)"
          rows={2}
        />
        <StagedFilesPicker files={stagedFiles} onChange={setStagedFiles} />
        <Button type="submit">Add goal</Button>
      </form>

      {groups.map((group) => (
        <section key={group.date} className="space-y-2">
          {multiDay && (
            <h2 className="text-sm font-medium text-gray-600">
              {group.date === today() ? `Today (${group.date})` : group.date}
            </h2>
          )}
          <ul className="space-y-3">
            {group.cards.map((card, index) => {
              const { goal: g, lineage, history } = card;
              const status = derivedStatus(g);
              if (editingId === g.id) {
                return (
                  <li key={g.id} className="rounded border p-3 space-y-2">
                    <Textarea value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="rounded border px-3 py-2 text-sm"
                    />
                    <Textarea
                      value={editCriterion}
                      onChange={(e) => setEditCriterion(e.target.value)}
                      placeholder="Done when…"
                      rows={2}
                    />
                    <Textarea
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder="Notes"
                      rows={2}
                    />
                    <AttachmentSection
                      entity={{ type: 'goal', id: g.id }}
                      attachments={attachments.attachmentsFor('goal', g.id)}
                      onUpload={(files) => attachments.uploadMany({ type: 'goal', id: g.id }, files)}
                      onDelete={attachments.remove}
                      quota={attachments.quota}
                      label={g.title}
                    />
                    <div className="flex gap-2">
                      <Button type="button" onClick={() => saveEdit(g.id)}>Save</Button>
                      <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                    </div>
                  </li>
                );
              }

              const linkedIds = linkedTaskIds(lineage);
              const linkedTasks = linkedIds.map((id) => tasksById.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t));
              const availableTasks = tasks.filter((t) => !linkedIds.includes(t.id));
              const isDragging = dragging?.active === true && dragging.id === g.id;
              const dropEdge =
                dragging && dragging.active && dragging.id !== g.id && dragging.date === g.date
                  ? dragging.overIndex < dragging.startIndex && index === dragging.overIndex
                    ? 'before'
                    : dragging.overIndex > dragging.startIndex && index === dragging.overIndex
                      ? 'after'
                      : null
                  : null;

              return (
                <li
                  key={g.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(g.id, el);
                    else rowRefs.current.delete(g.id);
                  }}
                  tabIndex={-1}
                  onKeyDown={(e) => {
                    if (!e.altKey || reordering) return;
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    const nextIndex = index + (e.key === 'ArrowUp' ? -1 : 1);
                    void moveTo(g, nextIndex, group.cards.length);
                  }}
                  className={`relative rounded border p-3 space-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    isDragging ? 'opacity-50 ring-2 ring-blue-300' : ''
                  }`}
                >
                  {dropEdge === 'before' && (
                    <div className="pointer-events-none absolute left-0 right-0 -top-2 h-1 rounded bg-blue-600" aria-hidden="true" />
                  )}
                  {dropEdge === 'after' && (
                    <div className="pointer-events-none absolute left-0 right-0 -bottom-2 h-1 rounded bg-blue-600" aria-hidden="true" />
                  )}
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      aria-label={`Drag to reorder ${g.title}`}
                      title="Drag to reorder (or use ↑ / ↓)"
                      disabled={reordering}
                      onPointerDown={(e) => beginDrag(e, g, index)}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{ touchAction: 'none', WebkitTouchCallout: 'none' }}
                      className="-my-2 -ml-2 inline-flex h-11 w-11 shrink-0 touch-none cursor-grab select-none items-center justify-center rounded text-lg leading-none text-gray-400 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-40 [-webkit-touch-callout:none]"
                    >
                      ⠿
                    </button>
                    <StatusBadge status={goalLifecycleStatus(status)} />
                    <span className={`whitespace-pre-wrap break-words ${status === 'done' ? 'line-through text-gray-400' : ''}`}>
                      {g.title}
                    </span>
                    <span className="ml-auto text-xs text-gray-400">{g.date}</span>
                  </div>
                  {g.criterion && (
                    <p className="whitespace-pre-wrap break-words text-sm text-gray-600">Done when: {g.criterion}</p>
                  )}
                  {g.notes && <p className="whitespace-pre-wrap break-words text-sm text-gray-500">{g.notes}</p>}
                  {g.carried_from && (
                    <p className="text-xs text-orange-600">
                      carried over from previous goal
                      {history.length > 0
                        ? ` · ${history.length} earlier version${history.length === 1 ? '' : 's'} in history`
                        : ''}
                    </p>
                  )}
                  {history.length > 0 && (
                    <details className="rounded border bg-gray-50 p-2 text-xs">
                      <summary className="cursor-pointer font-medium text-gray-600">
                        Goal history ({history.length} earlier version{history.length === 1 ? '' : 's'})
                      </summary>
                      <ol className="mt-2 space-y-2">
                        {[...history].reverse().map((version) => (
                          <li key={version.id} className="space-y-1 rounded border bg-white p-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={goalLifecycleStatus(derivedStatus(version))} />
                              <span className="font-medium">{version.title}</span>
                              <span className="ml-auto text-gray-400">{version.date}</span>
                            </div>
                            {version.criterion && (
                              <p className="whitespace-pre-wrap break-words text-gray-600">
                                Done when: {version.criterion}
                              </p>
                            )}
                            {version.notes && (
                              <p className="whitespace-pre-wrap break-words text-gray-500">{version.notes}</p>
                            )}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <div className="space-y-2 rounded border bg-gray-50 p-2">
                    <p className="text-xs font-medium text-gray-600">
                      Linked tasks ({linkedTasks.length})
                    </p>
                    {linkedTasks.length > 0 && (
                      <ul className="space-y-1">
                        {linkedTasks.map((t) => (
                          <li key={t.id} className="flex flex-wrap items-center gap-2 text-sm">
                            <StatusBadge status={taskLifecycleStatus(t)} title={`CalDAV STATUS:${t.status}`} />
                            <Link
                              href={t.archived_at ? `/outcomes#task-${t.id}` : `/tasks#task-${t.id}`}
                              className={`max-w-[320px] truncate underline decoration-gray-300 underline-offset-2 hover:decoration-gray-700 ${t.status === 'COMPLETED' ? 'line-through text-gray-400' : ''}`}
                              title={`Open task: ${t.title}`}
                            >
                              {t.title}
                            </Link>
                            <Button
                              type="button"
                              variant="ghost"
                              className="ml-auto"
                              onClick={() => void unlinkGoalFromTask(lineage.tip.id, t.id)}
                              aria-label={`Unlink task ${t.title}`}
                            >
                              unlink
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {availableTasks.length > 0 && (
                        <LinkPicker
                          label="+ Link task"
                          ariaLabel={`Link a task to ${g.title}`}
                          placeholder="Search tasks by title…"
                          items={availableTasks.map((t) => ({ id: t.id, label: t.title, meta: t.status === 'COMPLETED' ? 'done' : undefined }))}
                          onPick={(taskId) => linkGoalToTask(lineage.tip.id, taskId)}
                        />
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={convertingId === g.id}
                        onClick={() => void handleConvertGoal(g)}
                      >
                        {convertingId === g.id ? 'Converting…' : 'Convert to task'}
                      </Button>
                    </div>
                  </div>
                  <AttachmentSection
                    entity={{ type: 'goal', id: g.id }}
                    attachments={attachments.attachmentsFor('goal', g.id)}
                    onUpload={(files) => attachments.uploadMany({ type: 'goal', id: g.id }, files)}
                    onDelete={attachments.remove}
                    quota={attachments.quota}
                    compact
                    label={g.title}
                  />
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={reordering || index === 0}
                      onClick={() => void moveTo(g, index - 1, group.cards.length)}
                      aria-label={`Move ${g.title} up`}
                      title="Move up"
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={reordering || index === group.cards.length - 1}
                      onClick={() => void moveTo(g, index + 1, group.cards.length)}
                      aria-label={`Move ${g.title} down`}
                      title="Move down"
                    >
                      ↓
                    </Button>
                    <Button type="button" disabled={status === 'done'} onClick={() => setStatus(g, 'done')}>Done</Button>
                    <Button type="button" variant="danger" disabled={status === 'failed'} onClick={() => setStatus(g, 'failed')}>Failed</Button>
                    <Button type="button" variant="ghost" disabled={status === 'carried'} onClick={() => carryOver(g)}>Carry over</Button>
                    {status !== 'pending' && (
                      <Button type="button" variant="ghost" onClick={() => setStatus(g, 'pending')}>Reset</Button>
                    )}
                    <Button type="button" variant="ghost" onClick={() => startEdit(g)}>Edit</Button>
                    <Button type="button" variant="danger" onClick={() => void removeGoalWithAttachments(g.id)}>Delete</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {goals.length === 0 && <p className="text-gray-500">No goals.</p>}
    </div>
  );
}
