'use client';

import { useState } from 'react';
import { Button, Textarea, DateRangeButtons } from '@/components/ui';
import type { DateRange } from '@/lib/utils/date';
import type { Goal, GoalStatus } from '../types';
import { useGoals, derivedStatus } from '../hooks/useGoals';

const STATUS_COLORS: Record<GoalStatus, string> = {
  pending: 'text-gray-500',
  done: 'text-green-600',
  failed: 'text-red-600',
  carried: 'text-orange-600',
};

export function GoalsView() {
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
    carryOverYesterday,
    remove,
    pendingYesterday,
  } = useGoals(range);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editCriterion, setEditCriterion] = useState('');
  const [editNotes, setEditNotes] = useState('');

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

      {pendingYesterday > 0 && (
        <div className="rounded border border-orange-300 bg-orange-50 p-3 text-sm">
          <p className="mb-2">
            {pendingYesterday} incomplete goal(s) from previous day(s) can be carried over.
          </p>
          <Button type="button" onClick={carryOverYesterday}>Carry over all pending</Button>
        </div>
      )}

      <form onSubmit={addGoal} className="space-y-2 rounded border p-3">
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
                <span className={status === 'done' ? 'line-through text-gray-400' : ''}>
                  {g.title}
                </span>
                <span className="ml-auto text-xs text-gray-400">{g.date}</span>
              </div>
              {g.criterion && (
                <p className="text-sm text-gray-600">Done when: {g.criterion}</p>
              )}
              {g.notes && <p className="text-sm text-gray-500">{g.notes}</p>}
              {g.carried_from && (
                <p className="text-xs text-orange-600">carried over from previous goal</p>
              )}
              <div className="flex gap-2 flex-wrap">
                {status === 'pending' && (
                  <>
                    <Button type="button" onClick={() => setStatus(g, 'done')}>Done</Button>
                    <Button type="button" variant="danger" onClick={() => setStatus(g, 'failed')}>Failed</Button>
                    <Button type="button" variant="ghost" onClick={() => carryOver(g)}>Carry over</Button>
                  </>
                )}
                {status === 'carried' && (
                  <Button type="button" variant="ghost" onClick={() => carryOver(g)}>Carry over</Button>
                )}
                <Button type="button" variant="ghost" onClick={() => startEdit(g)}>Edit</Button>
                <Button type="button" variant="danger" onClick={() => remove(g.id)}>Delete</Button>
              </div>
            </li>
          );
        })}
        {goals.length === 0 && <li className="text-gray-500">No goals.</li>}
      </ul>
    </div>
  );
}
