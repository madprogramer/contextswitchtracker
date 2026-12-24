'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import { today, type DateRange } from '@/lib/utils/date';
import type { Goal, GoalStatus } from '../types';
import { useGoals, derivedStatus } from '../hooks/useGoals';
import { groupGoalsByDate, orderIndexForDate, orderedIdsForDate } from '../order';
import { usePageView } from '@/features/telemetry/usePageView';
import { AttachmentSection } from '@/features/attachments/components/AttachmentSection';
import { StagedFilesPicker } from '@/features/attachments/components/StagedFilesPicker';
import { useAttachments } from '@/features/attachments/hooks/useAttachments';

const STATUS_COLORS: Record<GoalStatus, string> = {
  pending: 'text-gray-500',
  done: 'text-green-600',
  failed: 'text-red-600',
  carried: 'text-orange-600',
};

type DragState = {
  id: string;
  date: string;
  pointerId: number;
  startIndex: number;
  overIndex: number;
};

export function GoalsView() {
  usePageView('page.goals');
  const [range, setRange] = useState<DateRange>('today');
  const {
    goals,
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

  const groups = useMemo(() => groupGoalsByDate(goals), [goals]);
  const multiDay = groups.length > 1;

  const [dragging, setDragging] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const pendingFocusId = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const id = pendingFocusId.current;
    if (!id) return;
    const el = rowRefs.current.get(id);
    if (el) {
      el.focus({ preventScroll: true });
      pendingFocusId.current = null;
    }
  }, [goals]);

  function setDragState(next: DragState | null) {
    dragRef.current = next;
    setDragging(next);
  }

  function beginDrag(e: React.PointerEvent<HTMLButtonElement>, goal: Goal, index: number) {
    if (reordering) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragState({
      id: goal.id,
      date: goal.date,
      pointerId: e.pointerId,
      startIndex: index,
      overIndex: index,
    });
  }

  function updateDrag(e: React.PointerEvent<HTMLButtonElement>) {
    const current = dragRef.current;
    if (!current || current.pointerId !== e.pointerId) return;

    const ids = orderedIdsForDate(goals, current.date);
    let overIndex = 0;
    for (const id of ids) {
      if (id === current.id) continue;
      const el = rowRefs.current.get(id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (e.clientY > rect.top + rect.height / 2) overIndex += 1;
    }
    overIndex = Math.max(0, Math.min(ids.length - 1, overIndex));
    if (overIndex !== current.overIndex) {
      setDragState({ ...current, overIndex });
    }
  }

  function clearDrag() {
    setDragState(null);
  }

  function endDrag(e: React.PointerEvent<HTMLButtonElement>) {
    const current = dragRef.current;
    if (!current || current.pointerId !== e.pointerId) return;
    clearDrag();
    if (current.overIndex === current.startIndex) return;
    const goal = goals.find((g) => g.id === current.id);
    if (!goal) return;
    const dayCount = orderedIdsForDate(goals, current.date).length;
    void moveTo(goal, current.overIndex, dayCount);
  }

  function cancelDrag(e: React.PointerEvent<HTMLButtonElement>) {
    if (dragRef.current?.pointerId === e.pointerId) clearDrag();
  }

  async function moveTo(goal: Goal, targetIndex: number, dayCount: number) {
    const fromIndex = orderIndexForDate(goals, goal.id);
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
            {group.goals.map((g, index) => {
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

              const isDragging = dragging?.id === g.id;
              const dropEdge =
                dragging && dragging.id !== g.id && dragging.date === g.date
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
                    void moveTo(g, nextIndex, group.goals.length);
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
                      onPointerMove={updateDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={cancelDrag}
                      className="touch-none cursor-grab select-none rounded px-1 text-gray-400 hover:text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ⠿
                    </button>
                    <span className={`font-medium ${STATUS_COLORS[status]}`}>
                      [{status}]
                    </span>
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
                    <p className="text-xs text-orange-600">carried over from previous goal</p>
                  )}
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
                      onClick={() => void moveTo(g, index - 1, group.goals.length)}
                      aria-label={`Move ${g.title} up`}
                      title="Move up"
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={reordering || index === group.goals.length - 1}
                      onClick={() => void moveTo(g, index + 1, group.goals.length)}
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
