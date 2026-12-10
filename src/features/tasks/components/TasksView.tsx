'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Textarea';
import { buildICS, downloadICS } from '@/lib/utils/ics';
import { CalendarFeedSettings } from '@/features/calendar/components/CalendarFeedSettings';
import { useTasks } from '../hooks/useTasks';
import type { Task } from '../types';

export function TasksView() {
  const { tasks, loading, addTask, toggleDone, updateTask, removeTask, promoteToGoal } = useTasks();
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [promoted, setPromoted] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  async function onAdd(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || !title.trim()) return;
    setSubmitting(true);
    const t = title;
    setTitle('');
    await addTask(t);
    setSubmitting(false);
  }

  async function onPromote(task: Task) {
    const res = await promoteToGoal(task);
    if (res) setPromoted((prev) => new Set(prev).add(task.id));
  }

  if (loading) return <p>Loading…</p>;

  const open = tasks.filter((t) => !t.done);
  const done = tasks.filter((t) => t.done);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Tasks</h1>
      <p className="text-sm text-gray-500">Mini todos captured from events or added here. Promote any to today&apos;s goals when you want to commit to it.</p>

      <form onSubmit={onAdd} className="space-y-2 rounded border p-3">
        <Textarea
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New task or free-form note… (Shift+Enter for new line)"
          rows={2}
          disabled={submitting}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void onAdd(e);
            }
          }}
        />
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={submitting || !title.trim()}>Add</Button>
          <span className="text-xs text-gray-500">Ctrl/Cmd+Enter to add</span>
        </div>
      </form>

      <ul className="space-y-2">
        {open.map((task) => {
          const isEditing = editingId === task.id;
          return (
            <li key={task.id} className="flex flex-wrap items-start gap-2 border rounded px-3 py-2">
              <input type="checkbox" className="mt-1" checked={task.done} onChange={() => void toggleDone(task)} />
              {isEditing ? (
                <>
                  <Textarea
                    className="flex-1 min-w-[200px]"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void (async () => { await updateTask(task.id, editTitle); setEditingId(null); })();
                      }
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    autoFocus
                  />
                  <Button type="button" onClick={async () => { await updateTask(task.id, editTitle); setEditingId(null); }}>Save</Button>
                  <Button type="button" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                </>
              ) : (
                <>
                  <span className="flex-1 min-w-[200px] whitespace-pre-wrap break-words">{task.title}</span>
                  {task.source_event_id && <span className="text-xs text-gray-400">from event</span>}
                  <Button type="button" variant="ghost" onClick={() => { setEditingId(task.id); setEditTitle(task.title); }}>edit</Button>
                  <Button type="button" variant="ghost" onClick={() => {
                    downloadICS(`cst-task-${task.id.slice(0, 8)}`, buildICS({
                      uid: `cst-task-${task.id}@contextswitchtracker`,
                      title: task.title,
                      description: task.source_event_id ? `CST task (from event ${task.source_event_id})` : 'CST task',
                      start: task.created_at,
                      allDay: true,
                    }));
                  }}>export .ics</Button>
                  <Button type="button" variant="ghost" onClick={() => void onPromote(task)} disabled={promoted.has(task.id)}>
                    {promoted.has(task.id) ? 'Added to today' : 'Add to today’s goals'}
                  </Button>
                  <Button type="button" variant="danger" onClick={() => void removeTask(task.id)}>delete</Button>
                </>
              )}
            </li>
          );
        })}
        {open.length === 0 && <li className="text-gray-500 text-sm">No open tasks.</li>}
      </ul>

      {done.length > 0 && (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm text-gray-600">Done ({done.length})</summary>
          <ul className="space-y-2 mt-2">
            {done.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start gap-2 border rounded px-3 py-2 opacity-70">
                <input type="checkbox" className="mt-1" checked={task.done} onChange={() => void toggleDone(task)} />
                <span className="flex-1 min-w-[200px] whitespace-pre-wrap break-words line-through">{task.title}</span>
                <Button type="button" variant="danger" onClick={() => void removeTask(task.id)}>delete</Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <CalendarFeedSettings />
    </div>
  );
}
