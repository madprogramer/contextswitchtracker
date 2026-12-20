'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { track } from '@/lib/telemetry/client';
import { signedDownloadUrl, signedUrls } from '../api';
import {
  ALLOWED_ACCEPT,
  formatBytes,
  fullViewPath,
  isImageMime,
  previewPath,
  type AttachmentEntity,
  type AttachmentRow,
} from '../lib';

interface AttachmentSectionProps {
  entity: AttachmentEntity;
  attachments: AttachmentRow[];
  onUpload: (files: File[]) => Promise<string[]>;
  onDelete: (row: AttachmentRow) => Promise<string | null>;
  quota?: { used: number; limit: number; warning: boolean; full: boolean };
  compact?: boolean;
  label?: string;
}

function fileKindLabel(row: Pick<AttachmentRow, 'mime_type'>): string {
  if (row.mime_type === 'application/pdf') return 'PDF';
  return row.mime_type.replace('image/', '').toUpperCase();
}

export function AttachmentSection({
  entity,
  attachments,
  onUpload,
  onDelete,
  quota,
  compact = false,
  label,
}: AttachmentSectionProps) {
  const supabase = createClient();
  const pickerRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const inputName = useId();
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const previewPaths = attachments.map((att) => previewPath(att));
  const previewPathKey = previewPaths.join('|');

  // Refresh signed preview URLs for gallery tiles; they expire after 5 minutes.
  useEffect(() => {
    const paths = previewPathKey ? previewPathKey.split('|') : [];
    if (paths.length === 0) return;
    let cancelled = false;
    const sign = async () => {
      const map = await signedUrls(supabase, paths);
      if (!cancelled) setUrls((prev) => ({ ...prev, ...map }));
    };
    void sign();
    const timer = setInterval(() => void sign(), 240_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [supabase, previewPathKey]);

  const currentIndex = lightboxId ? attachments.findIndex((a) => a.id === lightboxId) : -1;
  const current = currentIndex >= 0 ? attachments[currentIndex] : null;

  const openLightbox = useCallback((row: AttachmentRow) => {
    setLightboxId(row.id);
    setLightboxUrl(null);
    setDownloadUrl(null);
    setConfirmDelete(false);
    setErrors([]);
    track('attachment.view');
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxId(null);
    setLightboxUrl(null);
    setDownloadUrl(null);
    setConfirmDelete(false);
  }, []);

  // Signed view/download URLs for the open lightbox item.
  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    const viewPath = fullViewPath(current);
    void signedUrls(supabase, [viewPath]).then((map) => {
      if (!cancelled) setLightboxUrl(map[viewPath] ?? null);
    });
    void signedDownloadUrl(supabase, current).then((url) => {
      if (!cancelled) setDownloadUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, current]);

  // Keyboard navigation inside the lightbox.
  useEffect(() => {
    if (!current) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight' && attachments.length > 1) {
        const next = attachments[(currentIndex + 1) % attachments.length];
        if (next) openLightbox(next);
      }
      if (e.key === 'ArrowLeft' && attachments.length > 1) {
        const prev = attachments[(currentIndex - 1 + attachments.length) % attachments.length];
        if (prev) openLightbox(prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attachments, current, currentIndex, closeLightbox, openLightbox]);

  async function handleFiles(files: File[]) {
    if (files.length === 0 || busy) return;
    setErrors([]);
    setBusy(true);
    try {
      const uploadErrors = await onUpload(files);
      if (uploadErrors.length > 0) setErrors(uploadErrors);
    } catch {
      setErrors(['Upload failed unexpectedly. Please try again.']);
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    void handleFiles(files);
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const files = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (files.length === 0) return;
    e.preventDefault();
    void handleFiles(files);
  }

  async function handleDelete() {
    if (!current || deleting) return;
    setDeleting(true);
    const err = await onDelete(current);
    setDeleting(false);
    if (err) {
      setErrors([err]);
      return;
    }
    closeLightbox();
  }

  const visible = showAll ? attachments : attachments.slice(0, 4);
  const hiddenCount = attachments.length - visible.length;
  const percent = quota && quota.limit > 0 ? Math.min(100, Math.round((quota.used / quota.limit) * 100)) : 0;

  return (
    <div
      className={`space-y-1 rounded ${dragOver ? 'ring-2 ring-blue-400 ring-offset-2' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={onDrop}
      onPaste={onPaste}
      aria-label={label ? `Attachments for ${label}` : `Attachments (${entity.type})`}
    >
      <input
        ref={pickerRef}
        id={`${inputName}-files`}
        type="file"
        multiple
        accept={ALLOWED_ACCEPT}
        className="hidden"
        aria-label="Add photos or PDF files"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void handleFiles(files);
        }}
      />
      <input
        ref={cameraRef}
        id={`${inputName}-camera`}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-label="Take a photo"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void handleFiles(files);
        }}
      />

      {attachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {visible.map((att) => {
            const img = isImageMime(att.mime_type);
            const src = urls[previewPath(att)];
            return (
              <button
                key={att.id}
                type="button"
                onClick={() => openLightbox(att)}
                className="group relative h-16 w-16 overflow-hidden rounded border bg-gray-100 focus:outline-none focus:ring-2 focus:ring-black"
                title={`${att.file_name} · ${formatBytes(att.size_bytes)}`}
                aria-label={`Open attachment ${att.file_name}`}
              >
                {img && src ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase Storage URL
                  <img src={src} alt={att.file_name} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                ) : (
                  <span className="flex h-full w-full flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-gray-600">
                    <span>{fileKindLabel(att)}</span>
                    <span className="max-w-full truncate px-1 text-[9px] font-normal text-gray-500">{att.file_name}</span>
                  </span>
                )}
              </button>
            );
          })}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="h-16 rounded border bg-white px-2 text-xs text-gray-600 hover:bg-gray-50"
              title="Show all attachments"
            >
              +{hiddenCount}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          className={compact ? 'px-2 py-0.5 text-xs' : 'px-2 py-1 text-xs'}
          onClick={() => pickerRef.current?.click()}
          disabled={busy}
          aria-label="Attach photos or PDF files"
        >
          {busy ? 'Uploading…' : 'Attach'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className={compact ? 'px-2 py-0.5 text-xs' : 'px-2 py-1 text-xs'}
          onClick={() => cameraRef.current?.click()}
          disabled={busy}
        >
          Take photo
        </Button>
        {!compact && (
          <span className="text-[11px] text-gray-400">
            Drop or paste here · JPEG/PNG/WebP/GIF/PDF · max 10 MB each
          </span>
        )}
        {compact && attachments.length === 0 && (
          <span className="text-[11px] text-gray-400" title="You can also drag files here or paste a screenshot while this row is focused">
            drop / paste
          </span>
        )}
      </div>

      {quota && (quota.warning || quota.full) && (
        <p className={`text-[11px] ${quota.full ? 'text-red-700' : 'text-amber-700'}`}>
          Storage {formatBytes(quota.used)} of {formatBytes(quota.limit)} used ({percent}%)
          {quota.full ? ' — quota full; delete some attachments to upload more.' : ' — almost full.'}
        </p>
      )}

      {errors.length > 0 && (
        <ul className="space-y-0.5 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700" role="alert">
          {errors.map((err, i) => (
            <li key={i}>{err}</li>
          ))}
        </ul>
      )}

      {current && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Attachment preview: ${current.file_name}`}
          onClick={closeLightbox}
        >
          <div
            className="flex max-h-full w-full max-w-4xl flex-col gap-2 overflow-auto rounded bg-white p-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={current.file_name}>{current.file_name}</p>
                <p className="text-[11px] text-gray-500">
                  {fileKindLabel(current)} · {formatBytes(current.size_bytes)}
                  {current.width && current.height ? ` · ${current.width}×${current.height}` : ''}
                  {' · '}
                  {new Date(current.created_at).toLocaleString()}
                </p>
              </div>
              {attachments.length > 1 && (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    onClick={() => {
                      const prev = attachments[(currentIndex - 1 + attachments.length) % attachments.length];
                      if (prev) openLightbox(prev);
                    }}
                    aria-label="Previous attachment"
                  >
                    ‹
                  </Button>
                  <span className="text-xs text-gray-500">{currentIndex + 1} / {attachments.length}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    onClick={() => {
                      const next = attachments[(currentIndex + 1) % attachments.length];
                      if (next) openLightbox(next);
                    }}
                    aria-label="Next attachment"
                  >
                    ›
                  </Button>
                </div>
              )}
              <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={closeLightbox}>
                Close
              </Button>
            </div>

            <div className="flex min-h-[160px] items-center justify-center overflow-auto rounded bg-gray-50 p-2">
              {!lightboxUrl ? (
                <p className="text-sm text-gray-500">Loading preview…</p>
              ) : current.mime_type === 'application/pdf' ? (
                <iframe src={lightboxUrl} title={current.file_name} className="h-[65vh] w-full rounded border bg-white" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Supabase Storage URL
                <img
                  src={lightboxUrl}
                  alt={current.file_name}
                  className="max-h-[65vh] max-w-full rounded object-contain"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {downloadUrl ? (
                <a
                  href={downloadUrl}
                  className="rounded px-3 py-2 text-sm font-medium underline"
                  download={current.file_name}
                >
                  Download original
                </a>
              ) : (
                <span className="text-xs text-gray-400">Preparing download…</span>
              )}
              <span className="text-[11px] text-gray-400">Original file; EXIF/GPS preserved on download.</span>
              <span className="ml-auto">
                {confirmDelete ? (
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-red-700">Delete permanently?</span>
                    <Button type="button" variant="danger" disabled={deleting} onClick={() => void handleDelete()}>
                      {deleting ? 'Deleting…' : 'Yes, delete'}
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>Cancel</Button>
                  </span>
                ) : (
                  <Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>Delete</Button>
                )}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
