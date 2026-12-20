export type AttachmentEntityType = 'task' | 'event' | 'goal';

export interface AttachmentEntity {
  type: AttachmentEntityType;
  id: string;
}

export interface AttachmentRow {
  id: string;
  user_id: string;
  task_id: string | null;
  event_id: string | null;
  goal_id: string | null;
  storage_path: string;
  thumb_path: string | null;
  display_path: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  thumb_bytes: number | null;
  display_bytes: number | null;
  width: number | null;
  height: number | null;
  created_at: string;
}

export const ATTACHMENTS_BUCKET = 'attachments';
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const USER_QUOTA_BYTES = 500 * 1024 * 1024; // 500 MB soft cap
export const QUOTA_WARN_RATIO = 0.8;
export const MAX_THUMB_EDGE = 320;
export const MAX_DISPLAY_EDGE = 2048;

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
] as const;

export const IMAGE_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_ACCEPT = ALLOWED_MIME_TYPES.join(',');

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

export function extensionForMime(mime: string, fallbackName?: string): string {
  if (EXT_BY_MIME[mime]) return EXT_BY_MIME[mime];
  const fromName = fallbackName?.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  return 'bin';
}

export function normalizeMime(file: { type?: string; name?: string }): string {
  if (file.type) return file.type.toLowerCase();
  const ext = file.name?.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? '';
}

export function isAllowedMime(mime: string): boolean {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(mime);
}

export function isImageMime(mime: string): boolean {
  return IMAGE_MIME_TYPES.has(mime);
}

export function isGifMime(mime: string): boolean {
  return mime === 'image/gif';
}

/** Human-readable validation error, or null when the file is acceptable on its own. */
export function validateFile(file: { name?: string; type?: string; size: number }): string | null {
  const mime = normalizeMime(file);
  if (!isAllowedMime(mime)) {
    return `${file.name ?? 'File'}: unsupported type. Allowed: JPEG, PNG, WebP, GIF, PDF.`;
  }
  if (file.size <= 0) return `${file.name ?? 'File'}: empty file.`;
  if (file.size > MAX_FILE_BYTES) {
    return `${file.name ?? 'File'}: too large (${formatBytes(file.size)}). Max ${formatBytes(MAX_FILE_BYTES)} per file.`;
  }
  return null;
}

/** Quota check including derivatives; returns a message or null. */
export function validateQuota(usageBytes: number, addingBytes: number): string | null {
  if (usageBytes + addingBytes <= USER_QUOTA_BYTES) return null;
  const remaining = Math.max(0, USER_QUOTA_BYTES - usageBytes);
  return `Storage quota exceeded: ${formatBytes(usageBytes)} used of ${formatBytes(USER_QUOTA_BYTES)}. This upload needs ${formatBytes(addingBytes)} but only ${formatBytes(remaining)} is free.`;
}

export function entityColumn(type: AttachmentEntityType): 'task_id' | 'event_id' | 'goal_id' {
  return type === 'task' ? 'task_id' : type === 'event' ? 'event_id' : 'goal_id';
}

export function attachmentEntityKey(att: Pick<AttachmentRow, 'task_id' | 'event_id' | 'goal_id'>): string | null {
  if (att.task_id) return `task:${att.task_id}`;
  if (att.event_id) return `event:${att.event_id}`;
  if (att.goal_id) return `goal:${att.goal_id}`;
  return null;
}

export function entityKey(entity: AttachmentEntity): string {
  return `${entity.type}:${entity.id}`;
}

export function attachmentOriginalPath(userId: string, entity: AttachmentEntity, attachmentId: string, mime: string, fileName?: string): string {
  return `${userId}/${entity.type}/${entity.id}/${attachmentId}.${extensionForMime(mime, fileName)}`;
}

export function attachmentDerivativePath(
  userId: string,
  entity: AttachmentEntity,
  attachmentId: string,
  kind: 'thumb' | 'display',
  ext: string,
): string {
  return `${userId}/${entity.type}/${entity.id}/${attachmentId}.${kind}.${ext}`;
}

export function attachmentDerivativePaths(
  userId: string,
  entity: AttachmentEntity,
  attachmentId: string,
  thumbExt = 'webp',
  displayExt = thumbExt,
): { thumb: string; display: string } {
  return {
    thumb: attachmentDerivativePath(userId, entity, attachmentId, 'thumb', thumbExt),
    display: attachmentDerivativePath(userId, entity, attachmentId, 'display', displayExt),
  };
}

export function attachmentUsageBytes(rows: Pick<AttachmentRow, 'size_bytes' | 'thumb_bytes' | 'display_bytes'>[]): number {
  return rows.reduce((sum, r) => sum + (r.size_bytes ?? 0) + (r.thumb_bytes ?? 0) + (r.display_bytes ?? 0), 0);
}

export function quotaState(usageBytes: number) {
  const ratio = USER_QUOTA_BYTES > 0 ? usageBytes / USER_QUOTA_BYTES : 0;
  return {
    used: usageBytes,
    limit: USER_QUOTA_BYTES,
    ratio,
    warning: ratio >= QUOTA_WARN_RATIO,
    full: usageBytes >= USER_QUOTA_BYTES,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round((bytes / 1024) * 10) / 10} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

export function previewPath(att: Pick<AttachmentRow, 'thumb_path' | 'display_path' | 'storage_path'>): string {
  return att.thumb_path ?? att.display_path ?? att.storage_path;
}

export function fullViewPath(att: Pick<AttachmentRow, 'display_path' | 'storage_path'>): string {
  return att.display_path ?? att.storage_path;
}
