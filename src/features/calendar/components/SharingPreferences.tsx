'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { track } from '@/lib/telemetry/client';
import { MERGE_WINDOW_MINUTES, clampMergeWindowMinutes } from '@/lib/utils/schedule';
import {
  looksLikeMissingSharingSettings,
  useSharingSettings,
  type SharingSettings,
} from '../hooks/useSharingSettings';

function SharingPreferencesForm({
  initial,
  save,
}: {
  initial: SharingSettings;
  save: (next: SharingSettings) => Promise<boolean>;
}) {
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [mergeWindowMinutes, setMergeWindowMinutes] = useState(initial.mergeWindowMinutes);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    const ok = await save({
      displayName: displayName.trim(),
      mergeWindowMinutes: clampMergeWindowMinutes(mergeWindowMinutes),
    });
    setSaving(false);
    if (ok) {
      setSaved(true);
      track('share.preferences_save');
      setTimeout(() => setSaved(false), 2000);
    } else {
      setSaveError('Could not save sharing preferences.');
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">Your name in shared exports</span>
          <input
            value={displayName}
            onChange={(e) => { setDisplayName(e.target.value); setSaved(false); }}
            maxLength={80}
            placeholder="e.g. Ahmet"
            className="w-56 rounded border px-2 py-1 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium">
            Merge close events at yellow/red: {mergeWindowMinutes} min
          </span>
          <input
            type="range"
            min={MERGE_WINDOW_MINUTES.min}
            max={MERGE_WINDOW_MINUTES.max}
            step={5}
            value={mergeWindowMinutes}
            onChange={(e) => { setMergeWindowMinutes(Number(e.target.value)); setSaved(false); }}
            aria-label="Merge close events within minutes at yellow/red"
            className="w-56"
          />
        </label>
        <Button type="submit" disabled={saving || displayName.trim().length === 0}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        {saved && <span className="text-xs text-green-700" role="status">Saved</span>}
      </div>
      <p className="text-xs text-gray-500">
        Shared/exported titles start with <code>{displayName.trim() || 'Name'}:</code> at every traffic light.
        Same-day events on yellow/red are merged into one block when the gap between them is at most{' '}
        {mergeWindowMinutes} minutes.
      </p>
      {saveError && <p className="text-xs text-red-700">{saveError}</p>}
    </form>
  );
}

/** Sharing identity & privacy: owner title prefix and yellow/red merge window (stored in user_settings). */
export function SharingPreferences() {
  const { settings, loading, error, save } = useSharingSettings();

  return (
    <section id="preferences" className="rounded border p-3 space-y-2 scroll-mt-4">
      <div>
        <h2 className="font-medium">Sharing identity &amp; privacy</h2>
        <p className="text-xs text-gray-500">
          Saved to your account (not this browser) and used by share links, Send a schedule and Export today /
          Export tomorrow. Empty name falls back to your login email local-part until you enter one.
        </p>
      </div>
      {loading ? (
        <p className="text-sm text-gray-500">Loading preferences…</p>
      ) : error || !settings ? (
        <p className="text-xs text-red-700">
          {looksLikeMissingSharingSettings(error ?? '')
            ? `${error} — run \`supabase db push\` to apply the sharing preferences migration.`
            : error ?? 'Could not load sharing preferences.'}
        </p>
      ) : (
        <SharingPreferencesForm initial={settings} save={save} />
      )}
    </section>
  );
}
