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
    <nav className="border-b px-4 py-2 flex gap-4 text-sm">
      <Link href="/" className="font-semibold">Today</Link>
      <Link href="/goals">Goals</Link>
      <Link href="/timeline">Timeline</Link>
      <Link href="/tasks">Tasks</Link>
      <Link href="/commitments">Commitments</Link>
      <Link href="/interruptions">Interruptions</Link>
      <Link href="/data">Data</Link>
      <button onClick={signOut} className="ml-auto underline">Sign out</button>
    </nav>
  );
}
