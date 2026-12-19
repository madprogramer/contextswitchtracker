'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { createClient } from '@/lib/supabase/client';
import { insertTask } from '../api';
import { newListUid } from '../hooks/useTasks';
import { fieldToStored, parseQuickTask } from '../scheduleFields';
import { track } from '@/lib/telemetry/client';

const HELP = 'due:fri@14  start:tomorrow  !1..!9 / !high  +List';

/**
 * One-line task capture with todo.txt-style syntax:
 * `Send report due:fri@14 !high +Work`.
 */
export function QuickAddTask({ onAdded, compact }: { onAdded?: () => void; compact?: boolean }) {
  const supabase = createClient();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const parsed = useMemo(() => parseQuickTask(text), [text]);

  async function resolveList(userId: string, name: string | null) {
    if (!name) return null;
    const { data } = await supabase.from('task_lists').select('id,name').ilike('name', name).limit(1);
    if (data && data.length > 0) return (data[0] as { id: string }).id;
    const { data: created } = await supabase
      .from('task_lists')
      .insert({ user_id: userId, name, uid: newListUid() })
      .select('id')
      .single();
    return (created as { id: string } | null)?.id ?? null;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !parsed.title) return;
    setBusy(true);
    setMessage(null);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { setBusy(false); return; }
    const due = fieldToStored(parsed.due, 'due');
    const start = fieldToStored(parsed.start, 'start');
    const { error } = await insertTask(supabase, userData.user.id, {
      title: parsed.title,
      due_at: due.iso,
      due_all_day: due.allDay,
      dtstart_at: start.iso,
      dtstart_all_day: start.allDay,
      priority: parsed.priority,
      list_id: await resolveList(userData.user.id, parsed.listName),
    });
    setBusy(false);
    if (error) { setMessage(`Could not add: ${error.message}`); return; }
    track('task.quick_add');
    setText('');
    setMessage(`Added “${parsed.title}”`);
    setTimeout(() => setMessage(null), 2000);
    onAdded?.();
  }

  const chips = [
    parsed.start.date && `start ${parsed.start.date}${parsed.start.time ? ` ${parsed.start.time}` : ''}`,
    parsed.due.date && `due ${parsed.due.date}${parsed.due.time ? ` ${parsed.due.time}` : ''}`,
    parsed.priority > 0 && `P${parsed.priority}`,
    parsed.listName && `list ${parsed.listName}`,
  ].filter(Boolean) as string[];

  return (
    <form onSubmit={submit} className="space-y-1">
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 rounded border px-2 py-1 text-sm"
          placeholder={compact ? 'Quick task… due:fri !high' : `Quick task…  ${HELP}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Quick add task"
          title={HELP}
        />
        <Button type="submit" disabled={busy || !parsed.title}>{busy ? 'Adding…' : 'Add task'}</Button>
      </div>
      {(chips.length > 0 || parsed.unparsed.length > 0 || message) && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {chips.map((c) => <span key={c} className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-700">{c}</span>)}
          {parsed.unparsed.map((u) => <span key={u} className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800" title="Not understood; kept in the title">{u}?</span>)}
          {message && <span className="text-green-700">{message}</span>}
        </div>
      )}
    </form>
  );
}
