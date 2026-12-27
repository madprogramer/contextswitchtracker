'use client';

import Link from 'next/link';
import { CalendarFeedSettings } from './CalendarFeedSettings';
import { CalendarSubscriptions } from './CalendarSubscriptions';
import { DayLights } from './DayLights';
import { ScheduleExport } from './ScheduleExport';
import { SharingPreferences } from './SharingPreferences';
import { ShareLinks } from './ShareLinks';
import { usePageView } from '@/features/telemetry/usePageView';
import type { SchedulePreset } from '../rangePresets';
import type { ExportDaySources } from '../todayExport';

/** One home for sharing the schedule: share links + traffic lights, one-off export, personal feed, external calendars. */
export function CalendarHubView({
  initialExportPreset,
  initialExportSources,
}: {
  initialExportPreset?: SchedulePreset;
  initialExportSources?: ExportDaySources;
} = {}) {
  usePageView('page.share');
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Calendar &amp; sharing</h1>
        <p className="text-sm text-gray-500">
          Broadcast your schedule: give each person a share link at the right transparency, set traffic lights for
          sensitive days and tasks, or send a one-off export.
        </p>
        <nav className="mt-1 flex flex-wrap gap-3 text-xs">
          <Link className="underline font-medium" href="/calendar">← Calendar view</Link>
          <a className="underline" href="#preferences">Sharing preferences</a>
          <a className="underline" href="#share">Share links</a>
          <a className="underline" href="#days">Day lights</a>
          <a className="underline" href="#export">Send a schedule</a>
          <a className="underline" href="#personal">Personal feed</a>
          <a className="underline" href="#external">External calendars</a>
        </nav>
      </div>
      <SharingPreferences />
      <ShareLinks initialSources={initialExportSources} />
      <DayLights />
      <ScheduleExport initialPreset={initialExportPreset} initialSources={initialExportSources} />
      <CalendarFeedSettings />
      <CalendarSubscriptions />
    </div>
  );
}
