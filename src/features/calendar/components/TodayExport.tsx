'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { TrafficLight } from '@/components/ui/TrafficLight';
import { downloadICS } from '@/lib/utils/ics';
import { PRIVACY_LEVELS, logicalScheduleItems, scheduleToICS, scheduleToText, type PrivacyLevel, type ScheduleItem } from '@/lib/utils/schedule';
import { track } from '@/lib/telemetry/client';
import { useDayPrivacy } from '../hooks/useDayPrivacy';
import { useSchedule } from '../hooks/useSchedule';
import { useSharingSettings } from '../hooks/useSharingSettings';
import {
  EXPORT_DAYS,
  EXPORT_TODAY_GUIDE_HREF,
  dayExportSources,
  exportDayShareHref,
  exportDaySourcesLabel,
  todayExportBounds,
  todayExportDay,
  todayExportFilename,
  todayExportItems,
  todayExportTimeZone,
  todayExportTitle,
  tomorrowExportBounds,
  tomorrowExportDay,
  tomorrowExportFilename,
  tomorrowExportItems,
  tomorrowExportTitle,
  type ExportDay,
  type ExportDaySources,
} from '../todayExport';

const levelLabel = (level: PrivacyLevel) => PRIVACY_LEVELS.find((l) => l.value === level)?.label ?? level;

const DAY_LABEL: Record<ExportDay, string> = { today: 'Today', tomorrow: 'Tomorrow' };

type DayInfo = {
  kind: ExportDay;
  day: string;
  filename: string;
  title: string;
  shareHref: string;
  items: ScheduleItem[];
  rawCount: number;
  loading: boolean;
  error: string | null;
};

function countLabel(info: DayInfo): string {
  return info.loading ? '…' : `${info.rawCount} item${info.rawCount === 1 ? '' : 's'}`;
}

function detailNote(level: PrivacyLevel, dayLight: PrivacyLevel): string {
  const dayCap = dayLight === 'full' ? '' : `; day light caps to ${levelLabel(dayLight).toLowerCase()}`;
  if (level === 'full') return `notes included (long ones shortened)${dayCap}`;
  if (level === 'partial') return `shortened title + description excerpt${dayCap}`;
  return `Busy block only${dayCap}`;
}

/**
 * One-click owner export of today's AND tomorrow's events + tasks (#32):
 * separate .ics buttons share one export light; each has its own ▾ menu for
 * text/Markdown copy, privacy-safe Share for that day and the guide. Every
 * export also respects that local day's traffic light × each task's light
 * (least transparent wins). Pass `sources` to follow a page's active filters
 * (Calendar passes its Tasks/Events/Interruptions checkboxes, so a tasks-only
 * view exports tasks only).
 */
export function TodayExport({ sources }: { sources?: Partial<ExportDaySources> } = {}) {
  const effectiveSources = useMemo(() => dayExportSources(sources), [sources]);
  const sourceLabel = exportDaySourcesLabel(effectiveSources);
  const now = useMemo(() => new Date(), []);
  const todayBounds = useMemo(() => todayExportBounds(now), [now]);
  const tomorrowBounds = useMemo(() => tomorrowExportBounds(now), [now]);
  const todayDay = useMemo(() => todayExportDay(now), [now]);
  const tomorrowDay = useMemo(() => tomorrowExportDay(now), [now]);
  const todayFilename = useMemo(() => todayExportFilename(now), [now]);
  const tomorrowFilename = useMemo(() => tomorrowExportFilename(now), [now]);
  const todayTitle = useMemo(() => todayExportTitle(now), [now]);
  const tomorrowTitle = useMemo(() => tomorrowExportTitle(now), [now]);
  const timeZone = useMemo(() => todayExportTimeZone(), []);
  const [level, setLevel] = useState<PrivacyLevel>('full');
  const { levels: dayLevels, loading: lightsLoading, error: lightsError } = useDayPrivacy(todayDay, tomorrowDay);
  const sharing = useSharingSettings();
  const sharedName = sharing.settings?.displayName;
  const mergeMinutes = sharing.settings?.mergeWindowMinutes;
  const todaySchedule = useSchedule(todayBounds.from, todayBounds.to, effectiveSources);
  const tomorrowSchedule = useSchedule(tomorrowBounds.from, tomorrowBounds.to, effectiveSources);
  const privacyOptions = useMemo(
    () => ({ ownerLabel: sharedName, mergeWindowMinutes: mergeMinutes }),
    [sharedName, mergeMinutes],
  );
  const todayLogical = useMemo(() => logicalScheduleItems(todaySchedule.items), [todaySchedule.items]);
  const tomorrowLogical = useMemo(() => logicalScheduleItems(tomorrowSchedule.items), [tomorrowSchedule.items]);
  const todayItems = useMemo(
    () => todayExportItems(todayLogical, level, dayLevels, timeZone, privacyOptions),
    [todayLogical, level, dayLevels, timeZone, privacyOptions],
  );
  const tomorrowItems = useMemo(
    () => tomorrowExportItems(tomorrowLogical, level, dayLevels, timeZone, privacyOptions),
    [tomorrowLogical, level, dayLevels, timeZone, privacyOptions],
  );
  const days: Record<ExportDay, DayInfo> = {
    today: {
      kind: 'today',
      day: todayDay,
      filename: todayFilename,
      title: todayTitle,
      shareHref: exportDayShareHref('today', effectiveSources),
      items: todayItems,
      rawCount: todayLogical.length,
      loading: todaySchedule.loading,
      error: todaySchedule.error,
    },
    tomorrow: {
      kind: 'tomorrow',
      day: tomorrowDay,
      filename: tomorrowFilename,
      title: tomorrowTitle,
      shareHref: exportDayShareHref('tomorrow', effectiveSources),
      items: tomorrowItems,
      rawCount: tomorrowLogical.length,
      loading: tomorrowSchedule.loading,
      error: tomorrowSchedule.error,
    },
  };

  const [openMenu, setOpenMenu] = useState<ExportDay | null>(null);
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

  function blocked(info: DayInfo): boolean {
    return info.loading || lightsLoading || sharing.loading || !!info.error || !!lightsError || !!sharing.error;
  }

  function unavailable(kind: ExportDay): boolean {
    const info = days[kind];
    if (info.loading || lightsLoading || sharing.loading) return true;
    if (sharing.error) {
      setOpenMenu(kind);
      showNotice("Couldn't load sharing preferences — export blocked.");
      return true;
    }
    if (lightsError) {
      setOpenMenu(kind);
      showNotice("Couldn't load day traffic lights — export blocked.");
      return true;
    }
    if (info.error) {
      setOpenMenu(kind);
      showNotice(`Couldn't load ${kind}'s schedule.`);
      return true;
    }
    if (info.rawCount === 0) {
      setOpenMenu(kind);
      showNotice(`Nothing scheduled for ${kind} (${sourceLabel}) yet.`);
      return true;
    }
    return false;
  }

  function downloadIcs(kind: ExportDay) {
    if (unavailable(kind)) return;
    const info = days[kind];
    const ics = scheduleToICS(info.items, { name: info.title, includeNotes: true, timeZone });
    downloadICS(info.filename, ics);
    track(kind === 'today' ? 'share.export_today_ics' : 'share.export_tomorrow_ics');
    setOpenMenu(null);
    showNotice(`Downloaded ${kind}'s .ics (${levelLabel(level)}).`);
  }

  async function copyText(kind: ExportDay, format: 'text' | 'markdown') {
    if (unavailable(kind)) return;
    const info = days[kind];
    const text = scheduleToText(info.items, { format, title: info.title, includeNotes: true });
    try {
      await navigator.clipboard.writeText(text);
      track(kind === 'today' ? 'share.export_today_text' : 'share.export_tomorrow_text');
      setOpenMenu(null);
      showNotice(format === 'markdown' ? `Copied ${kind} as Markdown.` : `Copied ${kind} as text.`);
    } catch {
      setOpenMenu(kind);
      showNotice('Clipboard blocked — open Share / export to copy manually.');
    }
  }

  function buttonTitle(info: DayInfo): string {
    if (sharing.error) return "Couldn't load sharing preferences";
    if (lightsError) return "Couldn't load day traffic lights";
    if (info.error) return `Couldn't load ${info.kind}'s schedule`;
    if (info.loading || lightsLoading || sharing.loading) return `Loading ${info.kind}…`;
    const dayLight = dayLevels.get(info.day) ?? 'full';
    return `Download ${info.kind}'s ${sourceLabel} as .ics (${countLabel(info)}, ${levelLabel(level)}: ${detailNote(level, dayLight)}; day and task lights also apply)`;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <TrafficLight
        value={level}
        onChange={(next) => { setLevel(next); setOpenMenu(null); }}
        label="Export light for today & tomorrow"
        showText
      />
      {EXPORT_DAYS.map((kind) => {
        const info = days[kind];
        const cap = DAY_LABEL[kind];
        const isOpen = openMenu === kind;
        const dayLight = dayLevels.get(info.day) ?? 'full';
        return (
          <span key={kind} className="relative inline-flex items-center gap-1">
            <Button
              type="button"
              onClick={() => downloadIcs(kind)}
              disabled={blocked(info)}
              title={buttonTitle(info)}
            >
              Export {kind} (.ics)
            </Button>
            <button
              type="button"
              onClick={() => setOpenMenu((current) => (current === kind ? null : kind))}
              aria-haspopup="menu"
              aria-expanded={isOpen}
              aria-label={`${cap} export options`}
              title={`More ways to export ${kind}'s schedule`}
              className="rounded border px-2 py-1.5 text-sm leading-none hover:bg-gray-50"
            >
              ▾
            </button>

            {isOpen && (
              <>
                <button
                  type="button"
                  aria-label={`Close ${kind} export menu`}
                  className="fixed inset-0 z-10 cursor-default"
                  onClick={() => setOpenMenu(null)}
                />
                <div
                  role="menu"
                  aria-label={`${cap} export options`}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setOpenMenu(null);
                  }}
                  className="absolute right-0 top-full z-20 mt-1 w-72 max-w-[calc(100vw-2rem)] space-y-1 rounded border bg-white p-2 text-left shadow-lg"
                >
                  <p className="px-1 pb-1 text-xs text-gray-500">
                    {cap} · {countLabel(info)} ({info.day}) — {levelLabel(level)} light: {detailNote(level, dayLight)}
                    <span className="block">Sources: {sourceLabel}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-1 rounded bg-gray-50 px-2 py-1 text-xs text-gray-600">
                    <span>Export light</span>
                    <TrafficLight
                      value={level}
                      onChange={(next) => { setLevel(next); setOpenMenu(null); }}
                      label={`${cap} export light`}
                      showText
                    />
                    <span className="w-full text-[11px] text-gray-500">
                      {cap}&apos;s day light: {levelLabel(dayLight)}. Day and task lights also apply — least transparent wins.
                    </span>
                  </div>
                  {lightsError && <p className="px-1 text-xs text-red-700">Couldn&apos;t load day traffic lights.</p>}
                  {sharing.error && <p className="px-1 text-xs text-red-700">Couldn&apos;t load sharing preferences.</p>}
                  {info.error && <p className="px-1 text-xs text-red-700">Couldn&apos;t load {kind}&apos;s schedule.</p>}
                  {!info.loading && !lightsLoading && !sharing.loading && !info.error && !lightsError && !sharing.error && info.rawCount === 0 && (
                    <p className="px-1 text-xs text-gray-600">
                      Nothing scheduled {kind} — {sourceLabel} starting or due {kind} will appear here.
                    </p>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => downloadIcs(kind)}
                    disabled={blocked(info)}
                    className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
                  >
                    Download {kind}&apos;s .ics ({sourceLabel})
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void copyText(kind, 'text')}
                    disabled={blocked(info)}
                    className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
                  >
                    Copy {kind} as text
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void copyText(kind, 'markdown')}
                    disabled={blocked(info)}
                    className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-100 disabled:opacity-50"
                  >
                    Copy {kind} as Markdown
                  </button>
                  <div className="my-1 border-t" />
                  <Link
                    role="menuitem"
                    href={info.shareHref}
                    onClick={() => setOpenMenu(null)}
                    className="block rounded px-2 py-1.5 text-sm hover:bg-gray-100"
                  >
                    Share {kind} (privacy-safe) →
                    <span className="block text-xs text-gray-500">Pick a traffic light on the share page</span>
                  </Link>
                  <Link
                    role="menuitem"
                    href={EXPORT_TODAY_GUIDE_HREF}
                    onClick={() => setOpenMenu(null)}
                    className="block rounded px-2 py-1.5 text-sm hover:bg-gray-100"
                  >
                    How to export {kind}&apos;s schedule →
                  </Link>
                </div>
              </>
            )}
          </span>
        );
      })}
      {sourceLabel !== 'events and tasks' && (
        <span className="text-xs text-gray-500">Sources: {sourceLabel}</span>
      )}
      {notice && (
        <span className="text-xs text-gray-600" role="status">
          {notice}
        </span>
      )}
    </span>
  );
}
