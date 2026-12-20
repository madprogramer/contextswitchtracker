'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatBytes } from '../lib';
import { useAttachments } from '../hooks/useAttachments';

export function AttachmentUsageCard() {
  const { rows, loading, error, usageBytes, quota, removeAll } = useAttachments();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteErrors, setDeleteErrors] = useState<string[]>([]);

  const originals = rows.reduce((sum, r) => sum + (r.size_bytes ?? 0), 0);
  const derivatives = usageBytes - originals;
  const percent = quota.limit > 0 ? Math.min(100, Math.round((usageBytes / quota.limit) * 100)) : 0;

  async function onDeleteAll() {
    setBusy(true);
    setDeleteErrors([]);
    const errs = await removeAll();
    setBusy(false);
    setConfirming(false);
    if (errs.length > 0) setDeleteErrors(errs);
  }

  return (
    <section className="rounded border p-3 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">Photo &amp; file attachments</h2>
          <p className="text-xs text-gray-500">
            Private bucket, owner-only access, originals stored untouched (EXIF/GPS preserved).
            Thumbnails and display previews are EXIF-stripped derivatives.
          </p>
        </div>
        {rows.length > 0 && !confirming && (
          <Button type="button" variant="danger" onClick={() => setConfirming(true)}>Delete all attachments</Button>
        )}
      </div>

      {error && (
        <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">{error}</p>
      )}
      {loading ? (
        <p className="text-sm text-gray-500">Loading usage…</p>
      ) : (
        <>
          <div className="h-2 w-full overflow-hidden rounded bg-gray-100" aria-hidden="true">
            <div
              className={`h-full ${quota.full ? 'bg-red-600' : quota.warning ? 'bg-amber-500' : 'bg-black'}`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-sm text-gray-700">
            {formatBytes(usageBytes)} of {formatBytes(quota.limit)} used ({percent}%) · {rows.length} attachment{rows.length === 1 ? '' : 's'}
            <span className="ml-2 text-xs text-gray-500">
              originals {formatBytes(originals)} · previews {formatBytes(Math.max(0, derivatives))}
            </span>
          </p>
          {quota.warning && !quota.full && (
            <p className="text-xs text-amber-700">Storage is over 80% of the 500 MB per-user quota.</p>
          )}
          {quota.full && <p className="text-xs text-red-700">Storage quota is full; new uploads will be rejected.</p>}
        </>
      )}

      {confirming && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          <span>Delete all {rows.length} attachment(s) and their stored files? This cannot be undone.</span>
          <Button type="button" variant="danger" disabled={busy} onClick={() => void onDeleteAll()}>
            {busy ? 'Deleting…' : 'Yes, delete all'}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
        </div>
      )}

      {deleteErrors.length > 0 && (
        <ul className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700" role="alert">
          {deleteErrors.map((err, i) => <li key={i}>{err}</li>)}
        </ul>
      )}
    </section>
  );
}
