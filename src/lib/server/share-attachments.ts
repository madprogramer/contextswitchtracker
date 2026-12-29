// Server-only helpers for attachments exposed through share links (#22 phase 5).
import type { createAdminClient } from '@/lib/supabase/admin';
import type { AttachmentRow } from '@/features/attachments/lib';
import {
  EVENT_COLUMNS,
  TASK_COLUMNS_WITH_PRIVACY,
  dayOf,
  eventFromRow,
  isPrivacyLevel,
  leastTransparent,
  taskFromRow,
  type PrivacyLevel,
  type ScheduleEvent,
  type ScheduleItem,
} from '@/lib/utils/schedule';

type Admin = ReturnType<typeof createAdminClient>;

type ShareAttachmentColumns = Pick<
  AttachmentRow,
  'id' | 'task_id' | 'event_id' | 'goal_id' | 'file_name' | 'mime_type' | 'size_bytes' | 'created_at'
>;

export type ShareForAttachment = {
  id: string;
  user_id: string;
  level: unknown;
  include_events: boolean;
  include_tasks: boolean;
  include_interruptions: boolean;
  include_exif: boolean;
  time_zone: string;
};

/**
 * Adds token-gated attachment URLs to fully transparent (green) schedule items.
 * Redacted (partial/busy) items never receive attachment links.
 */
export async function attachShareAttachmentLinks(
  admin: Admin,
  params: { userId: string; shareToken: string; origin: string; items: ScheduleItem[] },
): Promise<{ items: ScheduleItem[]; error: string | null }> {
  const eligible = params.items.filter(
    (item): item is ScheduleItem => item.level === 'full' && (item.kind === 'task' || item.kind === 'event'),
  );
  if (eligible.length === 0) return { items: params.items, error: null };

  const taskIds = [...new Set(eligible.filter((item) => item.kind === 'task').map((item) => item.id))];
  const eventIds = [...new Set(eligible.filter((item): item is ScheduleEvent => item.kind === 'event').map((item) => item.seriesId ?? item.id))];
  const columns = 'id,task_id,event_id,goal_id,file_name,mime_type,size_bytes,created_at';
  const rows: ShareAttachmentColumns[] = [];

  if (taskIds.length > 0) {
    const { data, error } = await admin
      .from('attachments')
      .select(columns)
      .eq('user_id', params.userId)
      .in('task_id', taskIds)
      .order('created_at', { ascending: true });
    if (error) return { items: params.items, error: `attachments: ${error.message}` };
    rows.push(...((data ?? []) as unknown as ShareAttachmentColumns[]));
  }
  if (eventIds.length > 0) {
    const { data, error } = await admin
      .from('attachments')
      .select(columns)
      .eq('user_id', params.userId)
      .in('event_id', eventIds)
      .order('created_at', { ascending: true });
    if (error) return { items: params.items, error: `attachments: ${error.message}` };
    rows.push(...((data ?? []) as unknown as ShareAttachmentColumns[]));
  }
  if (rows.length === 0) return { items: params.items, error: null };

  const byEntity = new Map<string, ShareAttachmentColumns[]>();
  for (const row of rows) {
    const key = row.task_id ? `task:${row.task_id}` : row.event_id ? `event:${row.event_id}` : null;
    if (!key) continue;
    const list = byEntity.get(key);
    if (list) list.push(row);
    else byEntity.set(key, [row]);
  }

  const items = params.items.map((item) => {
    if (item.level !== 'full' || (item.kind !== 'task' && item.kind !== 'event')) return item;
    const entityId = item.kind === 'event' ? item.seriesId ?? item.id : item.id;
    const list = byEntity.get(`${item.kind}:${entityId}`);
    if (!list || list.length === 0) return item;
    return {
      ...item,
      attachments: list.map((row) => ({
        url: `${params.origin}/api/calendar/share/${params.shareToken}/attachments/${row.id}`,
        mimeType: row.mime_type,
        name: row.file_name,
      })),
    };
  });
  return { items, error: null };
}

async function loadDayLevel(admin: Admin, userId: string, date: string | null): Promise<PrivacyLevel | null> {
  if (!date) return null;
  const { data, error } = await admin
    .from('day_privacy')
    .select('level')
    .eq('user_id', userId)
    .eq('date', date)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data && isPrivacyLevel((data as { level?: unknown }).level)
    ? ((data as { level: PrivacyLevel }).level)
    : null;
}

export type ShareAttachmentAccess = { ok: true; stripExif: boolean } | { ok: false; reason: string };

/**
 * Re-checks on every download whether the attachment's owning item is still
 * eligible for this share link at full transparency. Revocations/redactions
 * therefore also cut off already-handed-out attachment URLs.
 */
export async function checkShareAttachmentAccess(
  admin: Admin,
  share: ShareForAttachment,
  row: Pick<AttachmentRow, 'task_id' | 'event_id' | 'goal_id'>,
): Promise<ShareAttachmentAccess> {
  try {
    if (!isPrivacyLevel(share.level) || share.level !== 'full') {
      return { ok: false, reason: 'share link is not fully transparent' };
    }
    const timeZone = share.time_zone || 'UTC';
    const stripExif = !share.include_exif;

    if (row.task_id) {
      if (!share.include_tasks) return { ok: false, reason: 'tasks are not included in this share' };
      const { data, error } = await admin
        .from('tasks')
        .select(TASK_COLUMNS_WITH_PRIVACY)
        .eq('id', row.task_id)
        .eq('user_id', share.user_id)
        .maybeSingle();
      if (error || !data) return { ok: false, reason: 'task not found' };
      const task = taskFromRow(data as unknown as Record<string, unknown>);
      // Archived/converted tasks are hidden from shared schedules and their feeds.
      if (task.archivedAt) return { ok: false, reason: 'task is archived' };
      const day = dayOf(task, timeZone);
      const dayLevel = await loadDayLevel(admin, share.user_id, day);
      const level = leastTransparent(share.level, dayLevel, task.privacy);
      if (level !== 'full') return { ok: false, reason: 'task is not fully transparent' };
      return { ok: true, stripExif };
    }

    if (row.event_id) {
      if (!share.include_events) return { ok: false, reason: 'events are not included in this share' };
      const { data, error } = await admin
        .from('events')
        .select(EVENT_COLUMNS)
        .eq('id', row.event_id)
        .eq('user_id', share.user_id)
        .maybeSingle();
      if (error || !data) return { ok: false, reason: 'event not found' };
      const event = eventFromRow(data as unknown as Record<string, unknown>, 'event');
      const day = dayOf(event, timeZone);
      const dayLevel = await loadDayLevel(admin, share.user_id, day);
      const level = leastTransparent(share.level, dayLevel, event.privacy);
      if (level !== 'full') return { ok: false, reason: 'event is not fully transparent' };
      return { ok: true, stripExif };
    }

    return { ok: false, reason: 'attachments on this entity type are not shared' };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'lookup failed' };
  }
}
