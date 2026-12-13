'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { downloadICS } from '@/lib/utils/ics';
import { toLocalDateString } from '@/lib/utils/date';
import { scheduleToICS, scheduleToText } from '@/lib/utils/schedule';
import { DEFAULT_SOURCES, useSchedule, type ScheduleSources } from '../hooks/useSchedule';
import { SCHEDULE_PRESETS, rangeLabel, scheduleBounds, type SchedulePreset } from '../rangePresets';

/**
 * One-off "send my schedule" export for a date range: .ics file (events as
 * VEVENT, tasks as VTODO) or text/Markdown to paste into chat or e-mail.
 */
export function ScheduleExport() {
  const [preset, setPreset] = useState<SchedulePreset>('next7');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [sources, setSources] = useState<ScheduleSources>(DEFAULT_SOURCES);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [format, setFormat] = useState<'text' | 'markdown'>('text');
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { from, to } = useMemo(
    () => scheduleBounds(preset, { from: customFrom, to: customTo }),
    [preset, customFrom, customTo],
  );
  const { items, loading, error } = useSchedule(from, to, sources);
  const label = rangeLabel(from, to);

  const generated = useMemo(
    () => scheduleToText(items, { format, title: `Schedule ${label}`, includeNotes }),
    [items, format, label, includeNotes],
  );
  const text = draft ?? generated;

  function toggle(key: keyof ScheduleSources) {
    setSources((prev) => ({ ...prev, [key]: !prev[key] }));
    setDraft(null);
  }

  function downloadIcs() {
    const ics = scheduleToICS(items, { name: `Schedule ${label}`, includeNotes });
    downloadICS(`cst-schedule-${toLocalDateString(from)}_${toLocalDateString(to)}`, ics);
  }

  async function copyText() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section id="export" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-medium">Send a schedule (one-off export)</h2>
        <p className="text-xs text-gray-500">
          Pick a range, then download an .ics file to attach to an invite or e-mail, or copy the schedule as text.
          Notes are left out unless you tick &quot;notes&quot;.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        {SCHEDULE_PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => { setPreset(p.value); setDraft(null); }}
            className={`rounded border px-2 py-1 text-xs ${preset === p.value ? 'bg-black text-white' : ''}`}
          >
            {p.label}
          </button>
        ))}
        {preset === 'custom' && (
          <span className="flex items-center gap-1 text-xs">
            <input type="date" className="rounded border px-1 py-0.5" value={customFrom} onChange={(e) => { setCustomFrom(e.target.value); setDraft(null); }} />
            –
            <input type="date" className="rounded border px-1 py-0.5" value={customTo} onChange={(e) => { setCustomTo(e.target.value); setDraft(null); }} />
          </span>
        )}
        <span className="text-xs text-gray-500">{label}</span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 items-center text-xs">
        <span className="font-medium">Include:</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={sources.tasks} onChange={() => toggle('tasks')} />Tasks</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={sources.unscheduledTasks} onChange={() => toggle('unscheduledTasks')} />Open tasks without date</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={sources.events} onChange={() => toggle('events')} />Events</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={sources.interruptions} onChange={() => toggle('interruptions')} />Interruptions</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={includeNotes} onChange={(e) => { setIncludeNotes(e.target.checked); setDraft(null); }} />Notes</label>
      </div>

      {error && <p className="text-xs text-red-700">Could not load everything: {error}</p>}

      <div className="flex flex-wrap gap-2 items-center">
        <Button type="button" onClick={downloadIcs} disabled={loading || items.length === 0}>Download .ics ({items.length})</Button>
        <Button type="button" onClick={() => void copyText()} disabled={loading}>{copied ? 'Copied' : 'Copy text'}</Button>
        <select className="rounded border px-2 py-1 text-xs" value={format} onChange={(e) => { setFormat(e.target.value as 'text' | 'markdown'); setDraft(null); }}>
          <option value="text">Plain text</option>
          <option value="markdown">Markdown</option>
        </select>
        {draft !== null && <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Reset edits</Button>}
      </div>

      <textarea
        className="w-full rounded border p-2 font-mono text-xs min-h-40"
        value={loading ? 'Loading…' : text}
        onChange={(e) => setDraft(e.target.value)}
        aria-label="Schedule text (editable before copying)"
      />
    </section>
  );
}
