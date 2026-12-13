'use client';

import { CalendarFeedSettings } from './CalendarFeedSettings';
import { CalendarSubscriptions } from './CalendarSubscriptions';
import { ScheduleExport } from './ScheduleExport';

/** One home for sharing the schedule: live subscribe link, one-off export, external calendars. */
export function CalendarHubView() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Calendar &amp; sharing</h1>
        <p className="text-sm text-gray-500">
          Broadcast your schedule: give people a live subscribe link, or send a one-off export for a few days.
        </p>
        <nav className="mt-1 flex flex-wrap gap-3 text-xs">
          <a className="underline" href="#subscribe">Subscribe link</a>
          <a className="underline" href="#export">Send a schedule</a>
          <a className="underline" href="#external">External calendars</a>
        </nav>
      </div>
      <CalendarFeedSettings />
      <ScheduleExport />
      <CalendarSubscriptions />
    </div>
  );
}
