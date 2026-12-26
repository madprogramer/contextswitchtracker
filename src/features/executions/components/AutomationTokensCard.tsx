'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { formatDateTime } from '@/lib/utils/date';
import { useAutomationTokens } from '../hooks/useAutomationTokens';

/**
 * Owner UI for automation API tokens. Raw tokens are generated in the browser,
 * shown once, and only their SHA-256 hash is stored in Supabase.
 */
export function AutomationTokensCard() {
  const { tokens, loading, error, createToken, rotateToken, updateToken, deleteToken } = useAutomationTokens();
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ label: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await createToken(label);
    setBusy(false);
    if (!result.ok) { setNotice(result.error); return; }
    setRevealed({ label: result.row.row.label, token: result.row.token });
    setCopied(false);
    setLabel('');
  }

  async function onRotate(id: string, tokenLabel: string) {
    if (busy) return;
    if (!window.confirm('Rotate this token? Existing runners using it will stop working immediately.')) return;
    setBusy(true);
    setNotice(null);
    const result = await rotateToken(id);
    setBusy(false);
    if (!result.ok) { setNotice(result.error); return; }
    setRevealed({ label: tokenLabel, token: result.row.token });
    setCopied(false);
  }

  async function onDelete(id: string, tokenLabel: string) {
    if (busy) return;
    if (!window.confirm(`Delete token “${tokenLabel}”? Runners using it will stop working.`)) return;
    setBusy(true);
    setNotice(null);
    const result = await deleteToken(id);
    setBusy(false);
    if (!result.ok) setNotice(result.error);
  }

  return (
    <details className="rounded border p-3 space-y-2">
      <summary className="cursor-pointer text-sm font-medium">
        Automation API &amp; tokens <span className="font-normal text-gray-500">({loading ? '…' : tokens.length})</span>
      </summary>
      <p className="text-xs text-gray-500">
        For shell scripts, schedulers and remote AI runners to start/finish task runs over HTTP. Tokens are bearer secrets,
        stored only as SHA-256 hashes (shown once here). Never put commands, prompts, outputs, env vars or secrets in
        execution labels/notes — only timing metadata is stored. Personal feeds/share links/ICS never expose executions.
      </p>

      {error && <p className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{error}</p>}
      {notice && <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{notice}</p>}

      <form onSubmit={(e) => void onCreate(e)} className="flex flex-wrap items-center gap-2">
        <input
          className="rounded border px-2 py-1 text-xs"
          placeholder="Token label (e.g. laptop, remote-ai)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={80}
          disabled={busy}
        />
        <Button type="submit" disabled={busy || !label.trim()}>{busy ? 'Working…' : 'Create token'}</Button>
      </form>

      {revealed && (
        <div className="space-y-1 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
          <p className="font-medium">Copy token for “{revealed.label}” now — it will not be shown again.</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-[200px] flex-1 break-all rounded bg-white px-2 py-1 font-mono">{revealed.token}</code>
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                await navigator.clipboard.writeText(revealed.token);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setRevealed(null)}>Hide</Button>
          </div>
          <p>Store it in the runner&apos;s environment (not in logs or the repo). Rotate or delete it here if leaked.</p>
        </div>
      )}

      {tokens.length > 0 && (
        <ul className="space-y-1">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1 text-xs">
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={t.enabled}
                  disabled={busy}
                  onChange={(e) => { void updateToken(t.id, { enabled: e.target.checked }); }}
                  aria-label={`Enable token ${t.label}`}
                />
                <span className={t.enabled ? 'font-medium' : 'text-gray-500 line-through'}>{t.label}</span>
              </label>
              <span className="text-gray-500">created {formatDateTime(t.created_at)}</span>
              {t.rotated_at && <span className="text-gray-500">rotated {formatDateTime(t.rotated_at)}</span>}
              <span className="text-gray-500">
                {t.last_used_at ? `last used ${formatDateTime(t.last_used_at)}` : 'never used'}
              </span>
              <span className="ml-auto flex gap-1">
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void onRotate(t.id, t.label)}>rotate</Button>
                <Button type="button" variant="danger" disabled={busy} onClick={() => void onDelete(t.id, t.label)}>delete</Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer text-gray-600">How to call the execution API</summary>
        <pre className="mt-2 overflow-x-auto rounded bg-gray-900 p-2 text-[11px] leading-relaxed text-gray-100">{`# Start a run (prints { execution: { id, ... } })
curl -s -X POST "${origin}/api/executions/start" \\
  -H "Authorization: Bearer $CST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"task_id":"<task-uuid>","actor_label":"my-runner","external_id":"job-123"}'

# Nested delegation: pass parent_execution_id from the parent run
# Optional: task_uid instead of task_id; actor_type self|machine|person; started_at ISO UTC;
# note (never secrets/outputs); source api|cli; origin internal (self-initiated) | external_request (someone above me requested it), root only

# Finish a run (idempotent)
curl -s -X POST "${origin}/api/executions/finish" \\
  -H "Authorization: Bearer $CST_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"execution_id":"<uuid>","status":"completed"}'

# Or finish by the start idempotency key:
# -d '{"external_id":"job-123","status":"failed"}'

# Runner shell helper: propagate a parent id to child commands
export CST_PARENT_EXECUTION_ID="<parent-uuid>"`}</pre>
      </details>
    </details>
  );
}
