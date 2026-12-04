'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useCalendarFeed } from '../hooks/useCalendarFeed';

export function CalendarFeedSettings() {
  const { feed, loading, createFeed, updateFeed, rotateToken } = useCalendarFeed();
  const [copied, setCopied] = useState(false);

  if (loading) return <p className="text-sm text-gray-500">Loading calendar feed…</p>;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const feedUrl = feed ? `${origin}/api/calendar/feed/${feed.token}` : '';

  async function copy() {
    if (!feedUrl) return;
    await navigator.clipboard.writeText(feedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="rounded border p-3 space-y-3">
      <div>
        <h2 className="font-medium">Calendar feed (subscribe)</h2>
        <p className="text-xs text-gray-500">Secret URL for calendar apps (Apple/Google/Outlook). Anyone with this URL can read the selected feed items. Rotate to revoke.</p>
      </div>

      {!feed ? (
        <Button type="button" onClick={() => void createFeed()}>Create calendar feed</Button>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={feed.enabled} onChange={(e) => void updateFeed({ enabled: e.target.checked })} />Enabled</label>
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={feed.include_events} onChange={(e) => void updateFeed({ include_events: e.target.checked })} />Events</label>
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={feed.include_tasks} onChange={(e) => void updateFeed({ include_tasks: e.target.checked })} />Tasks</label>
            <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={feed.include_interruptions} onChange={(e) => void updateFeed({ include_interruptions: e.target.checked })} />Interruptions</label>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <input className="flex-1 min-w-[220px] rounded border px-2 py-1 text-xs font-mono" readOnly value={feedUrl} />
            <Button type="button" variant="ghost" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy URL'}</Button>
            <Button type="button" variant="ghost" onClick={() => void rotateToken()}>Rotate token</Button>
          </div>
          <p className="text-xs text-amber-700">Treat this URL as a secret. Rotating invalidates the old URL.</p>
        </>
      )}
    </div>
  );
}
