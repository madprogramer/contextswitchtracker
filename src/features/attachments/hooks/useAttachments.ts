/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { track } from '@/lib/telemetry/client';
import {
  attachmentErrorMessage,
  copyAttachment,
  deleteAttachment,
  uploadAttachment,
  ATTACHMENTS_MIGRATION_HINT,
} from '../api';
import { createImageDerivatives } from '../image';
import {
  attachmentUsageBytes,
  entityColumn,
  entityKey,
  normalizeMime,
  quotaState,
  validateFile,
  validateQuota,
  type AttachmentEntity,
  type AttachmentEntityType,
  type AttachmentRow,
} from '../lib';

const EMPTY_ROWS: AttachmentRow[] = [];

export function useAttachments() {
  const supabase = createClient();
  const [rows, setRows] = useState<AttachmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const rowsRef = useRef<AttachmentRow[]>([]);

  const applyRows = useCallback((next: AttachmentRow[]) => {
    rowsRef.current = next;
    setRows(next);
  }, []);

  const load = useCallback(async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const { data, error: loadError } = await supabase
      .from('attachments')
      .select('*')
      .order('created_at', { ascending: false });
    if (loadError) {
      const message = attachmentErrorMessage(loadError);
      setError(message.includes(ATTACHMENTS_MIGRATION_HINT) ? message : `${message} — ${ATTACHMENTS_MIGRATION_HINT}`);
      applyRows([]);
    } else {
      setError(null);
      applyRows((data ?? []) as AttachmentRow[]);
    }
    setLoading(false);
  }, [supabase, applyRows]);

  useEffect(() => {
    void load();
  }, [load]);

  const byEntity = useMemo(() => {
    const map = new Map<string, AttachmentRow[]>();
    for (const row of rows) {
      const key = row.task_id
        ? entityKey({ type: 'task', id: row.task_id })
        : row.event_id
          ? entityKey({ type: 'event', id: row.event_id })
          : row.goal_id
            ? entityKey({ type: 'goal', id: row.goal_id })
            : null;
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(row);
      else map.set(key, [row]);
    }
    return map;
  }, [rows]);

  const attachmentsFor = useCallback(
    (type: AttachmentEntityType, id: string): AttachmentRow[] =>
      byEntity.get(entityKey({ type, id })) ?? EMPTY_ROWS,
    [byEntity],
  );

  /**
   * Validates, processes and uploads files sequentially. Returns human-readable
   * errors for files that failed; successful uploads are added to state.
   */
  const uploadMany = useCallback(
    async (entity: AttachmentEntity, files: File[]): Promise<string[]> => {
      if (files.length === 0) return [];
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return ['Not signed in.'];
      const userId = userData.user.id;
      const errors: string[] = [];

      for (const file of files) {
        const invalid = validateFile(file);
        if (invalid) {
          errors.push(invalid);
          continue;
        }
        const mime = normalizeMime(file);
        let derivatives;
        try {
          derivatives = await createImageDerivatives(file);
        } catch {
          errors.push(`${file.name}: could not read image; is the file corrupt or unsupported?`);
          continue;
        }
        const adding = file.size + (derivatives.thumb?.size ?? 0) + (derivatives.display?.size ?? 0);
        const quotaError = validateQuota(attachmentUsageBytes(rowsRef.current), adding);
        if (quotaError) {
          errors.push(`${file.name}: ${quotaError}`);
          continue;
        }
        const result = await uploadAttachment(supabase, userId, entity, file, mime, derivatives);
        if (!result.ok) {
          errors.push(result.error);
          continue;
        }
        applyRows([result.row, ...rowsRef.current]);
        track('attachment.upload');
      }
      return errors;
    },
    [supabase, applyRows],
  );

  const remove = useCallback(
    async (row: AttachmentRow): Promise<string | null> => {
      const result = await deleteAttachment(supabase, row);
      if (!result.ok) return result.error;
      applyRows(rowsRef.current.filter((r) => r.id !== row.id));
      track('attachment.delete');
      return null;
    },
    [supabase, applyRows],
  );

  /** Deletes attachment objects + metadata for an entity before the entity itself is removed. */
  const removeForEntity = useCallback(
    async (entity: AttachmentEntity): Promise<string[]> => {
      const col = entityColumn(entity.type);
      const list = rowsRef.current.filter((row) => row[col] === entity.id);
      const errors: string[] = [];
      const deletedIds = new Set<string>();
      for (const row of list) {
        const result = await deleteAttachment(supabase, row);
        if (result.ok) {
          deletedIds.add(row.id);
          track('attachment.delete');
        } else {
          errors.push(`${row.file_name}: ${result.error}`);
        }
      }
      if (deletedIds.size > 0) {
        applyRows(rowsRef.current.filter((row) => !deletedIds.has(row.id)));
      }
      return errors;
    },
    [supabase, applyRows],
  );

  /** Copies every attachment from one entity to another (conversions #29). */
  const copyForEntity = useCallback(
    async (from: AttachmentEntity, to: AttachmentEntity): Promise<string[]> => {
      const fromCol = entityColumn(from.type);
      const list = rowsRef.current.filter((row) => row[fromCol] === from.id);
      if (list.length === 0) return [];
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return ['Not signed in.'];
      const errors: string[] = [];
      let usage = attachmentUsageBytes(rowsRef.current);
      for (const row of list) {
        const adding = (row.size_bytes ?? 0) + (row.thumb_bytes ?? 0) + (row.display_bytes ?? 0);
        const quotaError = validateQuota(usage, adding);
        if (quotaError) {
          errors.push(`${row.file_name}: ${quotaError}`);
          continue;
        }
        const result = await copyAttachment(supabase, userData.user.id, row, to);
        if (!result.ok) {
          errors.push(`${row.file_name}: ${result.error}`);
          continue;
        }
        applyRows([result.row, ...rowsRef.current]);
        usage += adding;
        track('attachment.copy');
      }
      return errors;
    },
    [supabase, applyRows],
  );

  const removeAll = useCallback(async (): Promise<string[]> => {
    const list = [...rowsRef.current];
    const errors: string[] = [];
    const deletedIds = new Set<string>();
    for (const row of list) {
      const result = await deleteAttachment(supabase, row);
      if (result.ok) {
        deletedIds.add(row.id);
        track('attachment.delete');
      } else {
        errors.push(`${row.file_name}: ${result.error}`);
      }
    }
    if (deletedIds.size > 0) {
      applyRows(rowsRef.current.filter((row) => !deletedIds.has(row.id)));
    }
    return errors;
  }, [supabase, applyRows]);

  const usageBytes = useMemo(() => attachmentUsageBytes(rows), [rows]);
  const quota = useMemo(() => quotaState(usageBytes), [usageBytes]);

  return {
    rows,
    loading,
    error,
    reload: load,
    attachmentsFor,
    uploadMany,
    remove,
    removeForEntity,
    copyForEntity,
    removeAll,
    usageBytes,
    quota,
  };
}
