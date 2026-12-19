import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Nav } from '@/components/layout/Nav';
import { TelemetryProvider } from '@/features/telemetry/TelemetryProvider';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <TelemetryProvider>
      <div className="min-h-full flex flex-col">
        <Nav />
        <main className="flex-1 p-4 max-w-3xl mx-auto w-full">{children}</main>
      </div>
    </TelemetryProvider>
  );
}
