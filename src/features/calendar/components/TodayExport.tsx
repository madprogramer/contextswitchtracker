'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { downloadICS } from '@/lib/utils/ics';
import { scheduleToICS, scheduleToText } from '@/lib/utils/schedule';
import { track } from '@/lib/telemetry/client';
import { useSchedule } from '../hooks/useSchedule';
import {
  EXPORT_TODAY_GUIDE_HREF,
  SHARE_TODAY_HREF,
  TODAY_EXPORT_SOURCES,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportTimeZone,
  todayExportTitle,
} from '../todayExport';

/**
 * One-click owner export of today's events + tasks (#32): .ics download on the
 * main button; dropdown for text/Markdown copy, privacy-safe Share today and
 * the how-to guide. Full detail (notes included), unlike share links.
 */
export function TodayExport() {
  const now = useMemo(() => new Date(), []);
  const bounds = useMemo(() => todayExportBounds(now), [now]);
  const day = useMemo(() => todayExportDay(now), [now]);
  const filename = useMemo(() => todayExportFilename(now), [now]);
  const title = useMemo(() => todayExportTitle(now), [now]);
  const timeZone = useMemo(() => todayExportTimeZone(), []);
  const { items, loading, error } = useSchedule(bounds.from, bounds.to, TODAY_EXPORT_SOURCES);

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

  function emptyMessage(): boolean {
    if (loading) return true;
    if (error) {
      setOpen(true);
      showNotice("Couldn't load today's schedule.");
      return true;
    }
    if (items.length === 0) {
      setOpen(true);
      showNotice('Nothing scheduled for today yet.');
      return true;
    }
    return false;
  }

  function downloadIcs() {
    if (emptyMessage()) return;
    const ics = scheduleToICS(items, { name: title, includeNotes: true, timeZone });
    downloadICS(filename, ics);
    track('share.export_today_ics');
    setOpen(false);
    showNotice('Downloaded today\'s .ics.');
  }

  async function copyText(format: 'text' | 'markdown') {
    if (emptyMessage()) return;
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

  const countLabel = loading ? '…' : `${items.length} item${items.length === 1 ? '' : 's'}`;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="relative inline-flex items-center gap-1">
        <Button
          type="button"
          onClick={downloadIcs}
          disabled={loading || !!error}
          title={
            error
              ? "Couldn't load today's schedule"
              : loading
                ? 'Loading today…'
                : `Download today's events and tasks as .ics (${countLabel}, notes included)`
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
                Today · {countLabel} ({day}) — your full detail, notes included
              </p>
              {error && <p className="px-1 text-xs text-red-700">Couldn&apos;t load today&apos;s schedule.</p>}
              {!loading && !error && items.length === 0 && (
                <p className="px-1 text-xs text-gray-600">
                  Nothing scheduled today — events and tasks starting or due today will appear here.
                </p>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={downloadIcs}
                disabled={loading || !!error}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
              >
                Download today&apos;s .ics (events + tasks)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void copyText('text')}
                disabled={loading || !!error}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
              >
                Copy today as text
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void copyText('markdown')}
                disabled={loading || !!error}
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
