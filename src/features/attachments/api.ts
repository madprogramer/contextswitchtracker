import type { createClient } from '@/lib/supabase/client';
import type { Database } from '@/lib/supabase/database.types';
import type { ImageDerivatives } from './image';
import {
  ATTACHMENTS_BUCKET,
  attachmentDerivativePath,
  attachmentOriginalPath,
  extensionForMime,
  fullViewPath,
  previewPath,
  type AttachmentEntity,
  type AttachmentRow,
} from './lib';

type Supabase = ReturnType<typeof createClient>;
type AttachmentInsert = Database['public']['Tables']['attachments']['Insert'];

export const ATTACHMENTS_MIGRATION_HINT = 'Run `supabase db push` to apply the attachments migration (20261220020000_attachments.sql).';

function isMissingAttachmentsError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' || /attachments/i.test(error.message ?? '') && /does not exist|schema cache/i.test(error.message ?? '');
}

export function attachmentErrorMessage(error: { code?: string; message?: string; statusCode?: string | number } | null | undefined): string {
  if (!error) return 'Unknown attachments error';
  const message = error.message ?? 'Unknown attachments error';
  if (isMissingAttachmentsError(error)) return `${message} — ${ATTACHMENTS_MIGRATION_HINT}`;
  if (/bucket/i.test(message) || String(error.statusCode ?? '') === '404') {
    return `Attachments storage bucket is not ready (${message}). ${ATTACHMENTS_MIGRATION_HINT}`;
  }
  if (/mime|type/i.test(message) && /not allowed|invalid|unsupported/i.test(message)) {
    return `File type is not allowed by the attachments bucket: ${message}`;
  }
  if (/size|large/i.test(message) || String(error.statusCode ?? '') === '413') {
    return `File is too large for the attachments bucket: ${message}`;
  }
  return message;
}

export async function uploadAttachment(
  supabase: Supabase,
  userId: string,
  entity: AttachmentEntity,
  file: File,
  mime: string,
  derivatives: ImageDerivatives,
): Promise<{ ok: true; row: AttachmentRow } | { ok: false; error: string }> {
  const id = crypto.randomUUID();
  const originalPath = attachmentOriginalPath(userId, entity, id, mime, file.name);
  const thumb = derivatives.thumb;
  const display = derivatives.display;
  const thumbExt = thumb ? extensionForMime(thumb.type || 'image/webp') : null;
  const displayExt = display ? extensionForMime(display.type || 'image/webp') : null;
  const thumbPath = thumb && thumbExt ? attachmentDerivativePath(userId, entity, id, 'thumb', thumbExt) : null;
  const displayPath = display && displayExt ? attachmentDerivativePath(userId, entity, id, 'display', displayExt) : null;

  const uploaded: string[] = [];
  async function put(path: string, body: Blob, contentType: string): Promise<string | null> {
    const { error } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(path, body, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) return attachmentErrorMessage(error);
    uploaded.push(path);
    return null;
  }

  async function cleanup() {
    if (uploaded.length === 0) return;
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove(uploaded);
  }

  const originalError = await put(originalPath, file, mime);
  if (originalError) return { ok: false, error: originalError };

  if (thumb && thumbPath && thumbExt) {
    const err = await put(thumbPath, thumb, thumb.type || 'image/webp');
    if (err) {
      await cleanup();
      return { ok: false, error: err };
    }
  }
  if (display && displayPath && displayExt) {
    const err = await put(displayPath, display, display.type || 'image/webp');
    if (err) {
      await cleanup();
      return { ok: false, error: err };
    }
  }

  const row: AttachmentInsert = {
    id,
    user_id: userId,
    task_id: entity.type === 'task' ? entity.id : null,
    event_id: entity.type === 'event' ? entity.id : null,
    goal_id: entity.type === 'goal' ? entity.id : null,
    storage_path: originalPath,
    thumb_path: thumbPath,
    display_path: displayPath,
    file_name: file.name || 'file',
    mime_type: mime,
    size_bytes: file.size,
    thumb_bytes: thumb ? thumb.size : null,
    display_bytes: display ? display.size : null,
    width: derivatives.width,
    height: derivatives.height,
  };

  const { data, error } = await supabase.from('attachments').insert(row).select().single();
  if (error || !data) {
    await cleanup();
    return { ok: false, error: attachmentErrorMessage(error) };
  }
  return { ok: true, row: data as AttachmentRow };
}

function extensionFromPath(path: string | null): string | null {
  if (!path) return null;
  const base = path.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1) : null;
}

function mimeForDerivative(blob: Blob, path: string): string {
  if (blob.type) return blob.type;
  const ext = extensionFromPath(path)?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  return 'application/octet-stream';
}

/** Duplicates an attachment's stored objects + metadata onto another entity (e.g. task ↔ goal conversion). */
export async function copyAttachment(
  supabase: Supabase,
  userId: string,
  row: AttachmentRow,
  to: AttachmentEntity,
): Promise<{ ok: true; row: AttachmentRow } | { ok: false; error: string }> {
  const id = crypto.randomUUID();
  const originalDest = attachmentOriginalPath(userId, to, id, row.mime_type, row.file_name);
  const thumbExt = extensionFromPath(row.thumb_path);
  const displayExt = extensionFromPath(row.display_path);
  const thumbDest = row.thumb_path && thumbExt ? attachmentDerivativePath(userId, to, id, 'thumb', thumbExt) : null;
  const displayDest = row.display_path && displayExt ? attachmentDerivativePath(userId, to, id, 'display', displayExt) : null;

  const uploaded: string[] = [];
  async function copyObject(sourcePath: string, destPath: string, contentType?: string): Promise<string | null> {
    const { data: blob, error: downloadError } = await supabase.storage.from(ATTACHMENTS_BUCKET).download(sourcePath);
    if (downloadError || !blob) {
      return downloadError ? attachmentErrorMessage(downloadError) : 'Attachment file is missing from storage.';
    }
    const { error: uploadError } = await supabase.storage.from(ATTACHMENTS_BUCKET).upload(destPath, blob, {
      contentType: contentType ?? mimeForDerivative(blob, sourcePath),
      cacheControl: '3600',
      upsert: false,
    });
    if (uploadError) return attachmentErrorMessage(uploadError);
    uploaded.push(destPath);
    return null;
  }

  async function cleanup() {
    if (uploaded.length === 0) return;
    await supabase.storage.from(ATTACHMENTS_BUCKET).remove(uploaded);
  }

  const originalError = await copyObject(row.storage_path, originalDest, row.mime_type);
  if (originalError) return { ok: false, error: originalError };
  if (row.thumb_path && thumbDest) {
    const err = await copyObject(row.thumb_path, thumbDest);
    if (err) {
      await cleanup();
      return { ok: false, error: err };
    }
  }
  if (row.display_path && displayDest) {
    const err = await copyObject(row.display_path, displayDest);
    if (err) {
      await cleanup();
      return { ok: false, error: err };
    }
  }

  const insert: AttachmentInsert = {
    id,
    user_id: userId,
    task_id: to.type === 'task' ? to.id : null,
    event_id: to.type === 'event' ? to.id : null,
    goal_id: to.type === 'goal' ? to.id : null,
    storage_path: originalDest,
    thumb_path: thumbDest,
    display_path: displayDest,
    file_name: row.file_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    thumb_bytes: row.thumb_bytes,
    display_bytes: row.display_bytes,
    width: row.width,
    height: row.height,
  };
  const { data, error } = await supabase.from('attachments').insert(insert).select().single();
  if (error || !data) {
    await cleanup();
    return { ok: false, error: attachmentErrorMessage(error) };
  }
  return { ok: true, row: data as AttachmentRow };
}

export async function deleteAttachment(
  supabase: Supabase,
  row: Pick<AttachmentRow, 'id' | 'storage_path' | 'thumb_path' | 'display_path'>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const paths = [row.storage_path, row.thumb_path, row.display_path].filter((p): p is string => Boolean(p));
  if (paths.length > 0) {
    const { error: storageError } = await supabase.storage.from(ATTACHMENTS_BUCKET).remove(paths);
    if (storageError) return { ok: false, error: attachmentErrorMessage(storageError) };
  }
  const { error } = await supabase.from('attachments').delete().eq('id', row.id);
  if (error) return { ok: false, error: attachmentErrorMessage(error) };
  return { ok: true };
}

/** Batch sign object paths with a short TTL (default 5 minutes). */
export async function signedUrls(
  supabase: Supabase,
  paths: string[],
  expiresIn = 300,
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (unique.length === 0) return {};
  const { data, error } = await supabase.storage.from(ATTACHMENTS_BUCKET).createSignedUrls(unique, expiresIn);
  if (error || !data) return {};
  const map: Record<string, string> = {};
  data.forEach((item, index) => {
    const path = item.path ?? unique[index];
    const url = item.signedUrl ?? item.signedURL;
    if (path && url) map[path] = url;
  });
  return map;
}

/** Signed URL that forces a download of the original, untouched file. */
export async function signedDownloadUrl(supabase: Supabase, row: AttachmentRow): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .createSignedUrl(row.storage_path, 300, { download: row.file_name });
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export { fullViewPath, previewPath };
