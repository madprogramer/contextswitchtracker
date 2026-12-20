import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss, tokenFingerprint } from '@/lib/server/token-endpoint';
import {
  contentDisposition,
  downloadAttachmentBlob,
  stripImageMetadata,
} from '@/lib/server/attachment-files';
import { checkShareAttachmentAccess } from '@/lib/server/share-attachments';
import type { AttachmentRow } from '@/features/attachments/lib';

export const dynamic = 'force-dynamic';

const SCOPE = 'calendar-share-attachment';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound() {
  return new NextResponse('Not found', {
    status: 404,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

/**
 * Token-gated attachment download for share links. Mirrors the item's current
 * transparency (fully transparent items only) and strips EXIF/GPS unless the
 * share link explicitly opted into photo metadata.
 */
export async function GET(req: Request, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params;
  if (!token || token.length < 16) return notFound();
  if (!id || !UUID_RE.test(id)) return notFound();

  const limited = guardTokenRequest(req, SCOPE, token);
  if (limited) return limited;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return new NextResponse('Calendar sharing is not configured', { status: 503 });
  }

  const { data: share, error: shareError } = await admin
    .from('calendar_shares')
    .select('id,user_id,level,include_events,include_tasks,include_interruptions,include_exif,time_zone')
    .eq('token', token)
    .eq('enabled', true)
    .maybeSingle();
  if (shareError) {
    console.error(`[${SCOPE}] share lookup failed token=${tokenFingerprint(token)}: ${shareError.message}`);
    return new NextResponse('Attachments temporarily unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!share) {
    recordTokenMiss(req, SCOPE);
    return notFound();
  }

  const { data: attachment, error: attachmentError } = await admin
    .from('attachments')
    .select('*')
    .eq('id', id)
    .eq('user_id', share.user_id)
    .maybeSingle();
  if (attachmentError || !attachment) return notFound();
  const row = attachment as AttachmentRow;

  const access = await checkShareAttachmentAccess(admin, share, row);
  if (!access.ok) return notFound();

  const downloaded = await downloadAttachmentBlob(admin, row.storage_path);
  if (!downloaded.ok) {
    console.error(`[${SCOPE}] object fetch failed token=${tokenFingerprint(token)}: ${downloaded.error}`);
    return notFound();
  }
  const blob = downloaded.blob;

  const headers: Record<string, string> = {
    'Content-Type': row.mime_type,
    'Content-Disposition': contentDisposition('inline', row.file_name),
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  };

  // Default for share links: strip EXIF/GPS from images server-side.
  if (access.stripExif && row.mime_type.startsWith('image/')) {
    try {
      const original = Buffer.from(await blob.arrayBuffer());
      const stripped = await stripImageMetadata(original, row.mime_type);
      headers['Content-Length'] = String(stripped.byteLength);
      return new Response(new Uint8Array(stripped), { status: 200, headers });
    } catch (err) {
      // Fail closed: never fall back to the unstripped original.
      console.error(`[${SCOPE}] EXIF strip failed token=${tokenFingerprint(token)} id=${id}: ${err instanceof Error ? err.message : 'unknown'}`);
      return new NextResponse('Attachment temporarily unavailable', {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
      });
    }
  }

  headers['Content-Length'] = String(blob.size);
  return new Response(blob.stream(), { status: 200, headers });
}
