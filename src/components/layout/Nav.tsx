'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';

const REFRESH_MS = 5 * 60 * 1000;

/** Open tasks whose due time has passed; refreshed on navigation and every 5 minutes. */
function useOverdueCount() {
  const pathname = usePathname();
  const [count, setCount] = useState(0);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    const load = async () => {
      const { count: n } = await supabase
        .from('tasks')
        .select('id', { count: 'exact', head: true })
        .is('archived_at', null)
        .lt('due_at', new Date().toISOString())
        .in('status', ['NEEDS-ACTION', 'IN-PROCESS']);
      if (!cancelled) setCount(n ?? 0);
    };
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [pathname]);

  return count;
}

export function Nav() {
  const router = useRouter();
  const supabase = createClient();
  const overdue = useOverdueCount();

  async function signOut() {
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  return (
    <nav className="border-b px-4 py-2 flex flex-wrap gap-x-4 gap-y-1 text-sm items-center">
      <Link href="/" className="font-semibold">Today</Link>
      <Link href="/goals">Goals</Link>
      <Link href="/timeline">Timeline</Link>
      <Link
        href="/tasks"
        className="inline-flex items-center gap-1"
        onClick={() => { if (overdue > 0) track('task.overdue_badge_click'); }}
      >
        Tasks
        {overdue > 0 && (
          <span className="rounded-full bg-red-600 px-1.5 text-xs text-white" title={`${overdue} overdue task(s)`} aria-label={`${overdue} overdue`}>
            {overdue}
          </span>
        )}
      </Link>
      <Link href="/calendar">Calendar</Link>
      <Link href="/load">Load</Link>
      <Link href="/outcomes">Outcomes</Link>
      <Link href="/commitments">Commitments</Link>
      <Link href="/interruptions">Interruptions</Link>
      <Link href="/data">Data</Link>
      <Link href="/usage">Usage</Link>
      <Link href="/guide">Guide</Link>
      <span className="ml-auto flex items-center gap-4">
        <Link href="/calendar/share#share" className="rounded bg-black px-2 py-0.5 text-white">Share schedule</Link>
        <button onClick={signOut} className="underline">Sign out</button>
      </span>
    </nav>
  );
}
