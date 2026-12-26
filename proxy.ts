import { updateSession } from '@/lib/supabase/middleware';
import type { NextRequest } from 'next/server';

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Exclude token-authenticated public APIs (feeds, share links, export, execution ingestion) and static assets.
    '/((?!api/calendar/feed|api/calendar/share|api/export|api/executions|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
