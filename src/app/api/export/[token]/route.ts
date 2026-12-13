import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss } from '@/lib/server/token-endpoint';

export const dynamic = 'force-dynamic';

const SCHEMA = 'cst.export.v1';
const SCOPE_RL = 'data-export';

/** Tables included in the bundle. `time` marks the column used by the `days` filter. */
const DATASETS = {
  goals: { table: 'goals', time: null, order: { column: 'date', ascending: false } },
  events: { table: 'events', time: 'occurred_at', order: { column: 'occurred_at', ascending: false } },
  interruptions: { table: 'interruptions', time: 'occurred_at', order: { column: 'occurred_at', ascending: false } },
  metrics: { table: 'metrics', time: 'recorded_at', order: { column: 'recorded_at', ascending: true } },
  tasks: { table: 'tasks', time: 'created_at', order: { column: 'created_at', ascending: false } },
  tags: { table: 'tags', time: null, order: { column: 'name', ascending: true } },
  // event_tags has no user_id: ownership comes from the parent event.
  event_tags: { table: 'event_tags', time: null, order: { column: 'event_id', ascending: true }, viaEvent: true },
  metric_definitions: { table: 'metric_definitions', time: null, order: { column: 'name', ascending: true } },
  commitments: { table: 'commitments', time: null, order: { column: 'created_at', ascending: false } },
  commitment_history: { table: 'commitment_history', time: 'date', order: { column: 'date', ascending: true } },
  commitment_revisions: { table: 'commitment_revisions', time: 'changed_at', order: { column: 'changed_at', ascending: true } },
  // Traffic lights per day. Share links (calendar_shares) are deliberately NOT exported: they contain secret tokens.
  day_privacy: { table: 'day_privacy', time: 'date', order: { column: 'date', ascending: true } },
} as const;

type DatasetKey = keyof typeof DATASETS;

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 16) {
    return new NextResponse('Not found', { status: 404 });
  }

  const limited = guardTokenRequest(req, SCOPE_RL, token);
  if (limited) return limited;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return new NextResponse('Data export is not configured', { status: 503 });
  }

  const { data: owner } = await admin
    .from('export_tokens')
    .select('user_id, enabled')
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();

  if (!owner) {
    recordTokenMiss(req, SCOPE_RL);
    return new NextResponse('Not found', { status: 404 });
  }
  const userId = owner.user_id as string;

  const url = new URL(req.url);
  const daysRaw = Number(url.searchParams.get('days'));
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? Math.min(Math.floor(daysRaw), 3650) : null;
  const since = days
    ? new Date(Date.now() - days * 86400000).toISOString()
    : null;

  const requested = (url.searchParams.get('datasets') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is DatasetKey => s in DATASETS);
  const keys: DatasetKey[] = requested.length > 0 ? requested : (Object.keys(DATASETS) as DatasetKey[]);

  const results = await Promise.all(
    keys.map(async (key) => {
      const spec = DATASETS[key];
      if ('viaEvent' in spec && spec.viaEvent) {
        const { data, error } = await admin
          .from('event_tags')
          .select('*, events!inner(user_id)')
          .eq('events.user_id', userId)
          .order('event_id', { ascending: true })
          .limit(20000);
        if (error) return [key, { error: error.message }] as const;
        const rows = (data ?? []).map((row) => {
          const rest = { ...(row as Record<string, unknown>) };
          delete rest.events;
          return rest;
        });
        return [key, rows] as const;
      }
      let query = admin.from(spec.table).select('*').eq('user_id', userId);
      if (since && spec.time) query = query.gte(spec.time, since);
      const { data, error } = await query.order(spec.order.column, { ascending: spec.order.ascending }).limit(20000);
      if (error) return [key, { error: error.message }] as const;
      return [key, data ?? []] as const;
    }),
  );

  const datasets: Record<string, unknown> = {};
  const counts: Record<string, number> = {};
  const errors: Record<string, string> = {};
  for (const [key, value] of results) {
    if (!Array.isArray(value)) {
      errors[key] = value.error;
      continue;
    }
    datasets[key] = value;
    counts[key] = value.length;
  }

  const body = {
    schema: SCHEMA,
    generated_at: new Date().toISOString(),
    filters: { days, datasets: keys },
    counts,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
    data: datasets,
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'inline; filename="contextswitchtracker.json"',
      'Cache-Control': 'no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
