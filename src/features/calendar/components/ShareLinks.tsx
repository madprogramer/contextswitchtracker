'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { toLocalDateString } from '@/lib/utils/date';
import { track } from '@/lib/telemetry/client';
import { PRIVACY_LEVELS, applyPrivacy, logicalScheduleItems, scheduleToText, type PrivacyLevel } from '@/lib/utils/schedule';
import { useCalendarShares, type CalendarShare } from '../hooks/useCalendarShares';
import { useDayPrivacy } from '../hooks/useDayPrivacy';
import { useSchedule } from '../hooks/useSchedule';
import { useSharingSettings } from '../hooks/useSharingSettings';
import { rangeLabel, scheduleBounds } from '../rangePresets';
import { dayExportSources, type ExportDaySources } from '../todayExport';

function shareUrl(token: string) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/api/calendar/share/${token}`;
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Exactly what this link publishes for the next 7 days (same rules as the server). */
function SharePreview({ share }: { share: CalendarShare }) {
  const { from, to } = useMemo(() => scheduleBounds('next7'), []);
  const sources = useMemo(
    () => ({ tasks: share.include_tasks, events: share.include_events, interruptions: share.include_interruptions, unscheduledTasks: false }),
    [share.include_tasks, share.include_events, share.include_interruptions],
  );
  const { items, loading, error } = useSchedule(from, to, sources);
  const { levels, loading: lightsLoading } = useDayPrivacy(toLocalDateString(from), toLocalDateString(to));
  const sharing = useSharingSettings();
  const sharedName = sharing.settings?.displayName;
  const mergeMinutes = sharing.settings?.mergeWindowMinutes;

  const text = useMemo(() => {
    // Mirrors the server: linked task↔event pairs coalesce and archived tasks are hidden.
    const redacted = applyPrivacy(logicalScheduleItems(items), {
      linkLevel: share.level,
      dayLevels: levels,
      timeZone: browserTimeZone(),
      uidSalt: share.id,
      ownerLabel: sharedName,
      mergeWindowMinutes: mergeMinutes,
    });
    return scheduleToText(redacted, { format: 'text', title: `What "${share.name}" sees, ${rangeLabel(from, to)}`, includeNotes: true });
  }, [items, levels, share.level, share.id, share.name, from, to, sharedName, mergeMinutes]);

  if (error) return <p className="text-xs text-red-700">Preview failed: {error}</p>;
  if (sharing.error) return <p className="text-xs text-red-700">Preview failed: {sharing.error}</p>;
  return (
    <pre className="max-h-60 overflow-auto rounded bg-gray-50 p-2 text-xs whitespace-pre-wrap">
      {loading || lightsLoading || sharing.loading ? 'Loading…' : text}
    </pre>
  );
}

function ShareRow({ share, onUpdate, onRotate, onDelete }: {
  share: CalendarShare;
  onUpdate: (patch: Partial<CalendarShare>) => void;
  onRotate: () => void;
  onDelete: () => void;
}) {
  const [copied, setCopied] = useState<'https' | 'webcal' | null>(null);
  const [confirm, setConfirm] = useState<'rotate' | 'delete' | null>(null);
  const [preview, setPreview] = useState(false);
  const [name, setName] = useState(share.name);
  const url = shareUrl(share.token);
  const webcal = url.replace(/^https?:\/\//, 'webcal://');

  async function copy(kind: 'https' | 'webcal') {
    await navigator.clipboard.writeText(kind === 'https' ? url : webcal);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <li className={`rounded border p-3 space-y-2 ${share.enabled ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="rounded border px-2 py-1 text-sm font-medium"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (name.trim() && name.trim() !== share.name) onUpdate({ name: name.trim() }); else setName(share.name); }}
          aria-label="Share link name"
        />
        <TrafficLight value={share.level} onChange={(level) => onUpdate({ level })} label={share.name} size="md" showText />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={share.enabled} onChange={(e) => onUpdate({ enabled: e.target.checked })} />Enabled</label>
        <span className="ml-auto text-xs text-gray-500">
          {share.last_accessed_at ? `last used ${new Date(share.last_accessed_at).toLocaleString()}` : 'never used'}
          {share.rotated_at ? ` · rotated ${new Date(share.rotated_at).toLocaleDateString()}` : ''}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 items-center text-xs">
        <span className="font-medium">Include:</span>
        <label className="flex items-center gap-1"><input type="checkbox" checked={share.include_tasks} onChange={(e) => onUpdate({ include_tasks: e.target.checked })} />Tasks</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={share.include_events} onChange={(e) => onUpdate({ include_events: e.target.checked })} />Events</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={share.include_interruptions} onChange={(e) => onUpdate({ include_interruptions: e.target.checked })} />Interruptions</label>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 items-center text-xs">
        <span className="font-medium">Attachments:</span>
        <label className="flex items-center gap-1" title="Share-link attachments are token-gated links, included only on fully transparent (green) items.">
          <input type="checkbox" checked={share.include_exif} onChange={(e) => onUpdate({ include_exif: e.target.checked })} />
          Include photo metadata (EXIF/GPS)
        </label>
        <span className="text-gray-500">
          {share.include_exif
            ? 'Photos are shared untouched with EXIF/GPS.'
            : 'EXIF/GPS is stripped server-side (default).'}
          {' '}Only fully transparent (green) items carry token-gated attachment links.
        </span>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <input className="flex-1 min-w-[220px] rounded border px-2 py-1 text-xs font-mono" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={`${share.name} share URL`} />
        <Button type="button" onClick={() => void copy('https')}>{copied === 'https' ? 'Copied' : 'Copy URL'}</Button>
        <Button type="button" variant="ghost" onClick={() => void copy('webcal')}>{copied === 'webcal' ? 'Copied' : 'Copy webcal://'}</Button>
        <Button type="button" variant="ghost" onClick={() => { if (!preview) track('share.link.preview'); setPreview((p) => !p); }}>{preview ? 'Hide preview' : 'Preview what they see'}</Button>
      </div>

      {preview && <SharePreview share={share} />}

      <div className="flex flex-wrap gap-2 items-center">
        {confirm === null && (
          <>
            <Button type="button" variant="ghost" onClick={() => setConfirm('rotate')}>Rotate link (revoke)</Button>
            <Button type="button" variant="danger" onClick={() => setConfirm('delete')}>Delete</Button>
          </>
        )}
        {confirm === 'rotate' && (
          <>
            <span className="text-xs text-amber-800">Rotate? The current URL stops working immediately; {share.name} needs the new one.</span>
            <Button type="button" variant="danger" onClick={() => { onRotate(); setConfirm(null); }}>Yes, rotate</Button>
            <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          </>
        )}
        {confirm === 'delete' && (
          <>
            <span className="text-xs text-amber-800">Delete? The URL stops working immediately.</span>
            <Button type="button" variant="danger" onClick={() => { onDelete(); setConfirm(null); }}>Yes, delete</Button>
            <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
          </>
        )}
      </div>
    </li>
  );
}

/** Share links: one per person/calendar, each capped at a transparency level. */
export function ShareLinks({ initialSources }: { initialSources?: Partial<ExportDaySources> } = {}) {
  const { shares, loading, error, createShare, updateShare, rotateShare, deleteShare } = useCalendarShares();
  const [name, setName] = useState('');
  const [level, setLevel] = useState<PrivacyLevel>('busy');
  const [creating, setCreating] = useState(false);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    const sources = dayExportSources(initialSources);
    await createShare(name, level, {
      include_tasks: sources.tasks,
      include_events: sources.events,
      include_interruptions: sources.interruptions,
    });
    setName('');
    setLevel('busy');
    setCreating(false);
  }

  return (
    <section id="share" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-medium">Share links (for other people)</h2>
        <p className="text-xs text-gray-500">
          One link per person or calendar you share with. Each item is shown at the <strong>least transparent</strong> of:
          the link&apos;s light × the day&apos;s light × the task&apos;s light. New links start with the Calendar source
          filters you came from; adjust Tasks / Events / Interruptions on each link below.
        </p>
        <ul className="mt-1 flex flex-wrap gap-x-4 text-xs text-gray-600">
          {PRIVACY_LEVELS.map((l) => (
            <li key={l.value} className="flex items-center gap-1"><TrafficLight value={l.value} /> {l.label}: {l.description}</li>
          ))}
        </ul>
      </div>

      <div className="rounded bg-amber-50 p-2 text-xs text-amber-900 space-y-1">
        <p><strong>Links are secrets.</strong> Anyone who has a link (e.g. if it is forwarded) sees what that link allows. Only <strong>rotating</strong> or <strong>deleting</strong> it revokes access; disabling pauses it.</p>
        <p>Rotation is not retroactive: whatever a calendar app already downloaded stays on that device until the app next refreshes and gets &quot;Not found&quot;.</p>
        <p>Links are stored in your database so you can copy them again; anyone with access to the database (or a leak of it) could read them. Rotate all links if you suspect that.</p>
      </div>

      {error && <p className="text-xs text-red-700">{error.includes('calendar_shares') || error.includes('day_privacy') || error.includes('privacy') ? `${error} — run \`supabase db push\` to apply the privacy migration.` : error}</p>}

      <form onSubmit={onCreate} className="flex flex-wrap items-center gap-2">
        <input className="rounded border px-2 py-1 text-sm" placeholder="Who is this for? (e.g. Team, Family, Lucas)" value={name} onChange={(e) => setName(e.target.value)} />
        <TrafficLight value={level} onChange={setLevel} label="New link" size="md" showText />
        <Button type="submit" disabled={creating || !name.trim()}>Create share link</Button>
      </form>

      {loading ? (
        <p className="text-sm text-gray-500">Loading share links…</p>
      ) : (
        <ul className="space-y-2">
          {shares.map((s) => (
            <ShareRow
              key={s.id}
              share={s}
              onUpdate={(patch) => void updateShare(s.id, patch)}
              onRotate={() => void rotateShare(s.id)}
              onDelete={() => void deleteShare(s.id)}
            />
          ))}
          {shares.length === 0 && <li className="text-xs text-gray-500">No share links yet. New links start at red (busy only).</li>}
        </ul>
      )}
    </section>
  );
}
