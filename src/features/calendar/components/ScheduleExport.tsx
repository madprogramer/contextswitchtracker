'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { downloadICS } from '@/lib/utils/ics';
import { toLocalDateString } from '@/lib/utils/date';
import { track } from '@/lib/telemetry/client';
import { applyPrivacy, logicalScheduleItems, scheduleToICS, scheduleToText, type PrivacyLevel } from '@/lib/utils/schedule';
import { useSchedule, type ScheduleSources } from '../hooks/useSchedule';
import { useDayPrivacy } from '../hooks/useDayPrivacy';
import { useSharingSettings } from '../hooks/useSharingSettings';
import { SCHEDULE_PRESETS, rangeLabel, scheduleBounds, type SchedulePreset } from '../rangePresets';
import { EXPORT_TODAY_GUIDE_HREF, dayExportSources, type ExportDaySources } from '../todayExport';

/**
 * One-off "send my schedule" export for a date range: .ics file (events as
 * VEVENT, tasks as VTODO) or text/Markdown to paste into chat or e-mail.
 */
export function ScheduleExport({
  initialPreset,
  initialSources,
}: { initialPreset?: SchedulePreset; initialSources?: Partial<ExportDaySources> } = {}) {
  const [preset, setPreset] = useState<SchedulePreset>(initialPreset ?? 'next7');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [sources, setSources] = useState<ScheduleSources>(() => dayExportSources(initialSources));
  const [includeNotes, setIncludeNotes] = useState(false);
  const [level, setLevel] = useState<PrivacyLevel>('full');
  const [format, setFormat] = useState<'text' | 'markdown'>('text');
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { from, to } = useMemo(
    () => scheduleBounds(preset, { from: customFrom, to: customTo }),
    [preset, customFrom, customTo],
  );
  const { items: rawItems, loading, error } = useSchedule(from, to, sources);
  const { levels: dayLevels, loading: lightsLoading, error: lightsError } = useDayPrivacy(toLocalDateString(from), toLocalDateString(to));
  const sharing = useSharingSettings();
  const sharedName = sharing.settings?.displayName;
  const mergeMinutes = sharing.settings?.mergeWindowMinutes;
  const label = rangeLabel(from, to);

  // Same rules as share links: export light × day light × task light.
  // Coalesce linked task↔event pairs and hide archived tasks first.
  const items = useMemo(
    () => applyPrivacy(logicalScheduleItems(rawItems), {
      linkLevel: level,
      dayLevels,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      uidSalt: 'one-off-export',
      ownerLabel: sharedName,
      mergeWindowMinutes: mergeMinutes,
    }),
    [rawItems, level, dayLevels, sharedName, mergeMinutes],
  );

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
    const ics = scheduleToICS(items, { name: `Schedule ${label}`, includeNotes, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    downloadICS(`cst-schedule-${toLocalDateString(from)}_${toLocalDateString(to)}`, ics);
    track('share.export_ics');
  }

  async function copyText() {
    await navigator.clipboard.writeText(text);
    track('share.export_text');
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <section id="export" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-medium">Send a schedule (one-off export)</h2>
          <Link href={EXPORT_TODAY_GUIDE_HREF} className="text-xs underline text-gray-600">
            How to export today&apos;s schedule →
          </Link>
        </div>
        <p className="text-xs text-gray-500">
          Pick a range, then download an .ics file to attach to an invite or e-mail, or copy the schedule as text.
          Titles start with your saved sharing name; descriptions are shortened when long, yellow items show only an
          excerpt and red items hide them, and descriptions are left out unless you tick the box.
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
        <label className="flex items-center gap-1"><input type="checkbox" checked={includeNotes} onChange={(e) => { setIncludeNotes(e.target.checked); setDraft(null); }} />Descriptions (long ones shortened; yellow excerpt)</label>
      </div>
      {initialSources && (
        <p className="text-xs text-gray-500">Source filters carried over from Calendar — adjust them above if needed.</p>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Transparency for this recipient:</span>
        <TrafficLight value={level} onChange={(l) => { setLevel(l); setDraft(null); }} label="This export" size="md" showText />
        <span className="text-gray-500">Day and task lights still apply (the least transparent wins).</span>
      </div>

      {(error || lightsError || sharing.error) && <p className="text-xs text-red-700">Could not load everything: {[error, lightsError, sharing.error].filter(Boolean).join('; ')}</p>}

      <div className="flex flex-wrap gap-2 items-center">
        <Button type="button" onClick={downloadIcs} disabled={loading || lightsLoading || sharing.loading || !!lightsError || !!sharing.error || items.length === 0}>Download .ics ({items.length})</Button>
        <Button type="button" onClick={() => void copyText()} disabled={loading || lightsLoading || sharing.loading || !!lightsError || !!sharing.error}>{copied ? 'Copied' : 'Copy text'}</Button>
        <select className="rounded border px-2 py-1 text-xs" value={format} onChange={(e) => { setFormat(e.target.value as 'text' | 'markdown'); setDraft(null); }}>
          <option value="text">Plain text</option>
          <option value="markdown">Markdown</option>
        </select>
        {draft !== null && <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Reset edits</Button>}
      </div>

      <textarea
        className="w-full rounded border p-2 font-mono text-xs min-h-40"
        value={loading || lightsLoading || sharing.loading ? 'Loading…' : lightsError || sharing.error ? 'Traffic lights or sharing preferences could not be loaded, so export is blocked to avoid showing more than allowed.' : text}
        onChange={(e) => setDraft(e.target.value)}
        aria-label="Schedule text (editable before copying)"
      />
    </section>
  );
}
