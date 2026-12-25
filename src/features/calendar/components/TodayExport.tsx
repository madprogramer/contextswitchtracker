'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { downloadICS } from '@/lib/utils/ics';
import { PRIVACY_LEVELS, scheduleToICS, scheduleToText, type PrivacyLevel } from '@/lib/utils/schedule';
import { track } from '@/lib/telemetry/client';
import { useDayPrivacy } from '../hooks/useDayPrivacy';
import { useSchedule } from '../hooks/useSchedule';
import { useSharingSettings } from '../hooks/useSharingSettings';
import {
  EXPORT_TODAY_GUIDE_HREF,
  SHARE_TODAY_HREF,
  TODAY_EXPORT_SOURCES,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportItems,
  todayExportTimeZone,
  todayExportTitle,
} from '../todayExport';

const levelLabel = (level: PrivacyLevel) => PRIVACY_LEVELS.find((l) => l.value === level)?.label ?? level;

/**
 * One-click owner export of today's events + tasks (#32): .ics download on the
 * main button; dropdown for text/Markdown copy, privacy-safe Share today and
 * the how-to guide. The traffic lights cap what the export shows: export light
 * × today's day light × each task's light (least transparent wins).
 */
export function TodayExport() {
  const now = useMemo(() => new Date(), []);
  const bounds = useMemo(() => todayExportBounds(now), [now]);
  const day = useMemo(() => todayExportDay(now), [now]);
  const filename = useMemo(() => todayExportFilename(now), [now]);
  const title = useMemo(() => todayExportTitle(now), [now]);
  const timeZone = useMemo(() => todayExportTimeZone(), []);
  const [level, setLevel] = useState<PrivacyLevel>('full');
  const { levels: dayLevels, loading: lightsLoading, error: lightsError } = useDayPrivacy(day, day);
  const sharing = useSharingSettings();
  const sharedName = sharing.settings?.displayName;
  const mergeMinutes = sharing.settings?.mergeWindowMinutes;
  const { items: rawItems, loading, error } = useSchedule(bounds.from, bounds.to, TODAY_EXPORT_SOURCES);
  const items = useMemo(
    () => todayExportItems(rawItems, level, dayLevels, timeZone, {
      ownerLabel: sharedName,
      mergeWindowMinutes: mergeMinutes,
    }),
    [rawItems, level, dayLevels, timeZone, sharedName, mergeMinutes],
  );
  const dayLight = dayLevels.get(day) ?? 'full';

  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, []);

  function showNotice(message: string) {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3500);
  }

  function unavailable(): boolean {
    if (loading || lightsLoading || sharing.loading) return true;
    if (sharing.error) {
      setOpen(true);
      showNotice("Couldn't load sharing preferences — export blocked.");
      return true;
    }
    if (lightsError) {
      setOpen(true);
      showNotice("Couldn't load today's traffic light — export blocked.");
      return true;
    }
    if (error) {
      setOpen(true);
      showNotice("Couldn't load today's schedule.");
      return true;
    }
    if (rawItems.length === 0) {
      setOpen(true);
      showNotice('Nothing scheduled for today yet.');
      return true;
    }
    return false;
  }

  function downloadIcs() {
    if (unavailable()) return;
    const ics = scheduleToICS(items, { name: title, includeNotes: true, timeZone });
    downloadICS(filename, ics);
    track('share.export_today_ics');
    setOpen(false);
    showNotice(`Downloaded today's .ics (${levelLabel(level)}).`);
  }

  async function copyText(format: 'text' | 'markdown') {
    if (unavailable()) return;
    const text = scheduleToText(items, { format, title, includeNotes: true });
    try {
      await navigator.clipboard.writeText(text);
      track('share.export_today_text');
      setOpen(false);
      showNotice(format === 'markdown' ? 'Copied today as Markdown.' : 'Copied today as text.');
    } catch {
      setOpen(true);
      showNotice('Clipboard blocked — open Share / export to copy manually.');
    }
  }

  const countLabel = loading ? '…' : `${rawItems.length} item${rawItems.length === 1 ? '' : 's'}`;
  const blocked = loading || lightsLoading || sharing.loading || !!error || !!lightsError || !!sharing.error;
  const detailNote =
    level === 'full'
      ? `notes included (long ones shortened)${dayLight === 'full' ? '' : `; day light caps to ${levelLabel(dayLight).toLowerCase()}`}`
      : level === 'partial'
        ? `shortened title + description excerpt${dayLight === 'full' ? '' : `; day light caps to ${levelLabel(dayLight).toLowerCase()}`}`
        : `Busy block only${dayLight === 'full' ? '' : `; day light caps to ${levelLabel(dayLight).toLowerCase()}`}`;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <TrafficLight
        value={level}
        onChange={(next) => { setLevel(next); setOpen(false); }}
        label="Export today light"
        showText
      />
      <span className="relative inline-flex items-center gap-1">
        <Button
          type="button"
          onClick={downloadIcs}
          disabled={blocked}
          title={
            error || lightsError || sharing.error
              ? "Couldn't load today's schedule"
              : loading || lightsLoading || sharing.loading
                ? 'Loading today…'
                : `Download today's events and tasks as .ics (${countLabel}, ${levelLabel(level)}: ${detailNote}; day and task lights also apply)`
          }
        >
          Export today (.ics)
        </Button>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Today export options"
          title="More ways to export today's schedule"
          className="rounded border px-2 py-1.5 text-sm leading-none hover:bg-gray-50"
        >
          ▾
        </button>

        {open && (
          <>
            <button
              type="button"
              aria-label="Close today export menu"
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setOpen(false)}
            />
            <div
              role="menu"
              aria-label="Today export options"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
              }}
              className="absolute right-0 top-full z-20 mt-1 w-72 max-w-[calc(100vw-2rem)] space-y-1 rounded border bg-white p-2 text-left shadow-lg"
            >
              <p className="px-1 pb-1 text-xs text-gray-500">
                Today · {countLabel} ({day}) — {levelLabel(level)} light: {detailNote}
              </p>
              <div className="flex flex-wrap items-center gap-1 rounded bg-gray-50 px-2 py-1 text-xs text-gray-600">
                <span>Export light</span>
                <TrafficLight
                  value={level}
                  onChange={(next) => { setLevel(next); setOpen(false); }}
                  label="Today export light"
                  showText
                />
                <span className="w-full text-[11px] text-gray-500">
                  Today&apos;s day light: {levelLabel(dayLight)}. Day and task lights also apply — least transparent wins.
                </span>
              </div>
              {lightsError && <p className="px-1 text-xs text-red-700">Couldn&apos;t load today&apos;s traffic light.</p>}
              {sharing.error && <p className="px-1 text-xs text-red-700">Couldn&apos;t load sharing preferences.</p>}
              {error && <p className="px-1 text-xs text-red-700">Couldn&apos;t load today&apos;s schedule.</p>}
              {!loading && !lightsLoading && !sharing.loading && !error && !lightsError && !sharing.error && rawItems.length === 0 && (
                <p className="px-1 text-xs text-gray-600">
                  Nothing scheduled today — events and tasks starting or due today will appear here.
                </p>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={downloadIcs}
                disabled={blocked}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
              >
                Download today&apos;s .ics (events + tasks)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void copyText('text')}
                disabled={blocked}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
              >
                Copy today as text
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void copyText('markdown')}
                disabled={blocked}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
              >
                Copy today as Markdown
              </button>
              <div className="my-1 border-t" />
              <Link
                role="menuitem"
                href={SHARE_TODAY_HREF}
                onClick={() => setOpen(false)}
                className="block rounded px-2 py-1.5 text-sm hover:bg-gray-100"
              >
                Share today (privacy-safe) →
                <span className="block text-xs text-gray-500">Pick a traffic light on the share page</span>
              </Link>
              <Link
                role="menuitem"
                href={EXPORT_TODAY_GUIDE_HREF}
                onClick={() => setOpen(false)}
                className="block rounded px-2 py-1.5 text-sm hover:bg-gray-100"
              >
                How to export today&apos;s schedule →
              </Link>
            </div>
          </>
        )}
      </span>
      {notice && (
        <span className="text-xs text-gray-600" role="status">
          {notice}
        </span>
      )}
    </span>
  );
}
