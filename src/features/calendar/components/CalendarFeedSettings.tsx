'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FEED_WINDOW } from '@/lib/utils/schedule';
import { useCalendarFeed } from '../hooks/useCalendarFeed';

const PAST_OPTIONS = [7, 30, 90, 365];
const FUTURE_OPTIONS = [30, 180, 365, 730];

export function feedUrlFor(token: string, past: number, future: number, origin = typeof window !== 'undefined' ? window.location.origin : '') {
  const params = new URLSearchParams();
  if (past !== FEED_WINDOW.pastDefault) params.set('past', String(past));
  if (future !== FEED_WINDOW.futureDefault) params.set('future', String(future));
  const qs = params.toString();
  return `${origin}/api/calendar/feed/${token}${qs ? `?${qs}` : ''}`;
}

/** Subscribe link for calendar apps (Apple/Google/Outlook/Thunderbird). The URL is a secret. */
export function CalendarFeedSettings() {
  const { feed, loading, createFeed, updateFeed, rotateToken } = useCalendarFeed();
  const [copied, setCopied] = useState<'https' | 'webcal' | null>(null);
  const [past, setPast] = useState<number>(FEED_WINDOW.pastDefault);
  const [future, setFuture] = useState<number>(FEED_WINDOW.futureDefault);
  const [confirmRotate, setConfirmRotate] = useState(false);

  if (loading) return <p className="text-sm text-gray-500">Loading calendar feed…</p>;

  const feedUrl = feed ? feedUrlFor(feed.token, past, future) : '';
  const webcalUrl = feedUrl.replace(/^https?:\/\//, 'webcal://');

  async function copy(kind: 'https' | 'webcal') {
    if (!feedUrl) return;
    await navigator.clipboard.writeText(kind === 'https' ? feedUrl : webcalUrl);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <section id="personal" className="rounded border p-3 space-y-3 scroll-mt-4">
      <div>
        <h2 className="font-medium">Your personal feed (full detail, only for you)</h2>
        <p className="text-xs text-gray-500">
          For your own devices: it ignores traffic lights and always shows everything, including notes.
          To share with other people, use a share link above. Add this URL to Apple Calendar, Google Calendar (&quot;From URL&quot;), Outlook or Thunderbird and it stays up to date.
          Times are published in UTC, so they show correctly in every time zone. Open tasks are always included;
          events and closed tasks are limited to the window below.
        </p>
      </div>

      {!feed ? (
        <Button type="button" onClick={() => void createFeed()}>Create personal feed</Button>
      ) : (
        <>
          {!feed.enabled && (
            <p className="text-xs text-red-700">The feed is disabled; the URL currently returns &quot;Not found&quot;.</p>
          )}
          <div className="flex flex-wrap gap-2 items-center">
            <input
              className="flex-1 min-w-[220px] rounded border px-2 py-1 text-xs font-mono"
              readOnly
              value={feedUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Calendar feed URL"
            />
            <Button type="button" onClick={() => void copy('https')}>{copied === 'https' ? 'Copied' : 'Copy URL'}</Button>
            <Button type="button" variant="ghost" onClick={() => void copy('webcal')}>{copied === 'webcal' ? 'Copied' : 'Copy webcal://'}</Button>
            <a className="text-sm underline" href={webcalUrl}>Open in calendar app</a>
          </div>
          <p className="text-xs text-amber-700">
            Do not share this URL - it shows everything, including notes. Anyone who has it can read your schedule until
            you rotate it. Rotating revokes it (old subscriptions stop updating; what they already downloaded stays on their device).
          </p>

          <div className="flex flex-wrap gap-x-4 gap-y-2 items-center text-xs">
            <span className="font-medium">Include:</span>
            <label className="flex items-center gap-1"><input type="checkbox" checked={feed.enabled} onChange={(e) => void updateFeed({ enabled: e.target.checked })} />Enabled</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={feed.include_tasks} onChange={(e) => void updateFeed({ include_tasks: e.target.checked })} />Tasks</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={feed.include_events} onChange={(e) => void updateFeed({ include_events: e.target.checked })} />Events</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={feed.include_interruptions} onChange={(e) => void updateFeed({ include_interruptions: e.target.checked })} />Interruptions</label>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 items-center text-xs">
            <span className="font-medium">Window:</span>
            <label className="flex items-center gap-1">
              past
              <select className="rounded border px-1 py-0.5" value={past} onChange={(e) => setPast(Number(e.target.value))}>
                {PAST_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1">
              upcoming
              <select className="rounded border px-1 py-0.5" value={future} onChange={(e) => setFuture(Number(e.target.value))}>
                {FUTURE_OPTIONS.map((d) => <option key={d} value={d}>{d} days</option>)}
              </select>
            </label>
            <span className="text-gray-500">(part of the URL; re-copy after changing)</span>
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            {confirmRotate ? (
              <>
                <span className="text-xs">Rotate? Every existing subscription stops updating.</span>
                <Button type="button" variant="danger" onClick={() => { void rotateToken(); setConfirmRotate(false); }}>Yes, rotate</Button>
                <Button type="button" variant="ghost" onClick={() => setConfirmRotate(false)}>Cancel</Button>
              </>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setConfirmRotate(true)}>Rotate token (revoke)</Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
