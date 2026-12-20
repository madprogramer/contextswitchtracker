'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import type { Goal, GoalStatus } from '../types';
import { useGoals, derivedStatus } from '../hooks/useGoals';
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

      <ul className="space-y-3">
        {goals.map((g) => {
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
          return (
            <li key={g.id} className="rounded border p-3 space-y-2">
              <div className="flex items-start gap-2">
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
        {goals.length === 0 && <li className="text-gray-500">No goals.</li>}
      </ul>
    </div>
  );
}
