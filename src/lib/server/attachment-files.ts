// Server-only helpers for attachment bytes (service-role routes: export ZIP, share links).
import sharp from 'sharp';
import type { createAdminClient } from '@/lib/supabase/admin';
import { ATTACHMENTS_BUCKET, type AttachmentRow } from '@/features/attachments/lib';

type Admin = ReturnType<typeof createAdminClient>;

/** Removes path separators/control chars and bounds length. Used for ZIP entries and Content-Disposition. */
export function sanitizeAttachmentFileName(name: string | null | undefined): string {
  const cleaned = (name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '_')
    .replace(/[\\/]/g, '_')
    .trim();
  if (!cleaned) return 'file';
  return cleaned.length > 140 ? cleaned.slice(0, 140) : cleaned;
}

/** Deterministic path inside the archive ZIP: attachments/<entity>s/<entity-id>/<attachment-id>-<name>. */
export function attachmentArchivePath(
  row: Pick<AttachmentRow, 'id' | 'task_id' | 'event_id' | 'goal_id' | 'file_name'>,
): string {
  const name = sanitizeAttachmentFileName(row.file_name);
  if (row.task_id) return `attachments/tasks/${row.task_id}/${row.id}-${name}`;
  if (row.event_id) return `attachments/events/${row.event_id}/${row.id}-${name}`;
  if (row.goal_id) return `attachments/goals/${row.goal_id}/${row.id}-${name}`;
  return `attachments/unlinked/${row.id}-${name}`;
}

export function attachmentEntityType(
  row: Pick<AttachmentRow, 'task_id' | 'event_id' | 'goal_id'>,
): 'task' | 'event' | 'goal' | null {
  if (row.task_id) return 'task';
  if (row.event_id) return 'event';
  if (row.goal_id) return 'goal';
  return null;
}

/** RFC 6266 / RFC 5987 header value with an ASCII fallback and UTF-8 filename*. */
export function contentDisposition(disposition: 'inline' | 'attachment', fileName: string | null | undefined): string {
  const safe = sanitizeAttachmentFileName(fileName);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export async function downloadAttachmentBlob(
  admin: Admin,
  path: string,
): Promise<{ ok: true; blob: Blob } | { ok: false; error: string }> {
  const { data, error } = await admin.storage.from(ATTACHMENTS_BUCKET).download(path);
  if (error || !data) return { ok: false, error: error?.message ?? 'Object not found in attachments bucket' };
  return { ok: true, blob: data };
}

/**
 * Strips EXIF/GPS (and other image metadata) server-side with sharp.
 * The image is auto-oriented before its EXIF orientation tag is removed so it
 * still displays upright. GIFs stay animated. PDFs have no EXIF and pass through.
 */
export async function stripImageMetadata(buffer: Buffer, mimeType: string): Promise<Buffer> {
  if (!mimeType.startsWith('image/')) return buffer;
  if (mimeType === 'image/gif') {
    return sharp(buffer, { animated: true, failOn: 'none' }).gif().toBuffer();
  }
  const image = sharp(buffer, { failOn: 'none' }).rotate();
  switch (mimeType) {
    case 'image/jpeg':
      return image.jpeg({ quality: 95 }).toBuffer();
    case 'image/png':
      return image.png().toBuffer();
    case 'image/webp':
      return image.webp({ quality: 95 }).toBuffer();
    default:
      return image.toBuffer();
  }
}

/** Returns stripped bytes when `strip` is true and the type is an image, otherwise the original buffer. */
export async function maybeStripImageMetadata(buffer: Buffer, mimeType: string, strip: boolean): Promise<Buffer> {
  if (!strip || !mimeType.startsWith('image/')) return buffer;
  return stripImageMetadata(buffer, mimeType);
}
