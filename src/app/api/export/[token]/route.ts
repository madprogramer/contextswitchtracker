import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss } from '@/lib/server/token-endpoint';
import { createZipStream, type ZipEntrySource } from '@/lib/server/zip';
import {
  attachmentArchivePath,
  attachmentEntityType,
  downloadAttachmentBlob,
  maybeStripImageMetadata,
} from '@/lib/server/attachment-files';
import type { AttachmentRow } from '@/features/attachments/lib';

export const dynamic = 'force-dynamic';

const SCHEMA = 'cst.export.v1';
const SCOPE_RL = 'data-export';

/** Tables included in the bundle. `time` marks the column used by the `days` filter. */
const DATASETS = {
  goals: { table: 'goals', time: null, order: { column: 'date', ascending: false } },
  goal_tasks: { table: 'goal_tasks', time: null, order: { column: 'created_at', ascending: true } },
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
  // Delegated/machine execution ledger (#33). Automation token hashes are secrets and never exported.
  task_executions: { table: 'task_executions', time: 'started_at', order: { column: 'started_at', ascending: false } },
  // Append-only closure history; hard-deleting a task removes its outcome rows.
  task_outcomes: { table: 'task_outcomes', time: 'closed_at', order: { column: 'closed_at', ascending: false } },
  // Precedence dependencies (distinct from tasks.parent_id decomposition and goal_tasks).
  task_dependencies: { table: 'task_dependencies', time: null, order: { column: 'created_at', ascending: true } },
} as const;

type DatasetKey = keyof typeof DATASETS;
type ExportKey = DatasetKey | 'attachments';
const ALL_EXPORT_KEYS: ExportKey[] = [...(Object.keys(DATASETS) as DatasetKey[]), 'attachments'];

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!token || token.length < 16) {
    return new NextResponse('Not found', { status: 404 });
  }

  const limited = guardTokenRequest(req, SCOPE_RL, token);
  if (limited) return limited;

  let admin: ReturnType<typeof createAdminClient>;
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
    .filter((s): s is ExportKey => s === 'attachments' || s in DATASETS);
  const keys: ExportKey[] = requested.length > 0 ? requested : ALL_EXPORT_KEYS;
  const tableKeys = keys.filter((key): key is DatasetKey => key !== 'attachments');
  const includeAttachmentMetadata = keys.includes('attachments');
  const wantZip = (url.searchParams.get('format') ?? 'json').toLowerCase() === 'zip';
  const stripExifParam = url.searchParams.get('strip_exif');
  const stripExif = stripExifParam === '1' || stripExifParam === 'true';

  const results = await Promise.all(
    tableKeys.map(async (key) => {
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

  let attachmentRows: AttachmentRow[] = [];
  let attachmentError: string | null = null;
  if (includeAttachmentMetadata || wantZip) {
    let attachmentQuery = admin.from('attachments').select('*').eq('user_id', userId);
    if (since) attachmentQuery = attachmentQuery.gte('created_at', since);
    const { data, error } = await attachmentQuery.order('created_at', { ascending: false }).limit(5000);
    if (error) attachmentError = error.message;
    else attachmentRows = (data ?? []) as unknown as AttachmentRow[];
  }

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
  if (includeAttachmentMetadata) {
    if (attachmentError) {
      errors.attachments = attachmentError;
    } else {
      datasets.attachments = attachmentRows;
      counts.attachments = attachmentRows.length;
    }
  }

  const body = {
    schema: SCHEMA,
    generated_at: new Date().toISOString(),
    filters: wantZip
      ? { days, datasets: keys, format: 'zip', strip_exif: stripExif }
      : { days, datasets: keys },
    counts,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
    data: datasets,
  };

  if (!wantZip) {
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

  // ZIP archive: manifest JSON first, then attachment originals (or EXIF-stripped
  // copies when ?strip_exif=1). Streamed one entry at a time.
  const selectedOwnerTypes = new Set<string>();
  if (keys.includes('tasks')) selectedOwnerTypes.add('task');
  if (keys.includes('events')) selectedOwnerTypes.add('event');
  if (keys.includes('goals')) selectedOwnerTypes.add('goal');
  const zipRows = requested.length > 0 && selectedOwnerTypes.size > 0
    ? attachmentRows.filter((row) => {
      const type = attachmentEntityType(row);
      return type !== null && selectedOwnerTypes.has(type);
    })
    : attachmentRows;

  const manifest = JSON.stringify(body, null, 2);
  const skipped: string[] = [];
  async function* zipEntries(): AsyncGenerator<ZipEntrySource> {
    yield { name: 'contextswitchtracker.json', data: Buffer.from(manifest, 'utf8') };
    if (!includeAttachmentMetadata && attachmentError) {
      yield {
        name: 'ATTACHMENT_ERRORS.txt',
        data: Buffer.from(`Attachments could not be loaded: ${attachmentError}\n`, 'utf8'),
      };
      return;
    }
    for (const row of zipRows) {
      const downloaded = await downloadAttachmentBlob(admin, row.storage_path);
      if (!downloaded.ok) {
        skipped.push(`${row.file_name}: ${downloaded.error}`);
        continue;
      }
      let data: ZipEntrySource['data'] = downloaded.blob;
      if (stripExif && row.mime_type.startsWith('image/')) {
        try {
          const original = Buffer.from(await downloaded.blob.arrayBuffer());
          data = await maybeStripImageMetadata(original, row.mime_type, true);
        } catch (err) {
          console.error(`[data-export] EXIF strip failed id=${row.id}: ${err instanceof Error ? err.message : 'unknown'}`);
          skipped.push(`${row.file_name}: could not strip photo metadata (file omitted)`);
          continue;
        }
      }
      yield { name: attachmentArchivePath(row), data };
    }
    if (skipped.length > 0) {
      yield {
        name: 'ATTACHMENT_ERRORS.txt',
        data: Buffer.from(`Some attachments could not be bundled:\n${skipped.join('\n')}\n`, 'utf8'),
      };
    }
  }

  const date = new Date().toISOString().slice(0, 10);
  return new Response(createZipStream(zipEntries()), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="contextswitchtracker-${date}.zip"`,
      'Cache-Control': 'no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
