'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

/**
 * Optional closure/learning note for a closed/failed task. Stored as task
 * outcome metadata (`tasks.outcome_note`, synced to the latest `task_outcomes`
 * row) — never auto-created as a Timeline entry and never blocks closing.
 */
export function OutcomeNoteEditor({
  initialNote,
  onSave,
  compact = true,
}: {
  initialNote: string | null | undefined;
  onSave: (note: string | null) => Promise<unknown>;
  compact?: boolean;
}) {
  const [note, setNote] = useState(initialNote ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dirty = (note.trim() || null) !== (initialNote?.trim() || null);

  async function save() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await onSave(note.trim() || null);
      setMessage('Saved');
    } catch {
      setMessage('Could not save note');
    }
    setBusy(false);
  }

  return (
    <div className={`flex flex-wrap items-center gap-1 ${compact ? 'text-xs' : 'text-sm'}`}>
      <input
        className={`min-w-[180px] flex-1 rounded border px-2 py-1 ${compact ? 'text-xs' : 'text-sm'}`}
        value={note}
        onChange={(e) => { setNote(e.target.value); setMessage(null); }}
        placeholder="Outcome / learning note (optional)"
        aria-label="Outcome note (optional)"
      />
      <Button type="button" variant="ghost" onClick={() => void save()} disabled={busy || !dirty}>
        {busy ? 'Saving…' : 'Save note'}
      </Button>
      {message && <span className="text-gray-500">{message}</span>}
    </div>
  );
}
