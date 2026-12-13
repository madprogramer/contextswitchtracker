'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export function Nav() {
  const router = useRouter();
  const supabase = createClient();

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
      <Link href="/tasks">Tasks</Link>
      <Link href="/calendar">Calendar</Link>
      <Link href="/commitments">Commitments</Link>
      <Link href="/interruptions">Interruptions</Link>
      <Link href="/data">Data</Link>
      <span className="ml-auto flex items-center gap-4">
        <Link href="/calendar#export" className="rounded bg-black px-2 py-0.5 text-white">Share schedule</Link>
        <button onClick={signOut} className="underline">Sign out</button>
      </span>
    </nav>
  );
}
