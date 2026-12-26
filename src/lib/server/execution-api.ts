// Server-only helpers for the token-authenticated execution ingestion API (#33).
// Never log raw bearer tokens, request bodies or secret-bearing fields.
import { createHash } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { guardTokenRequest, recordTokenMiss } from '@/lib/server/token-endpoint';

export const EXECUTION_SCOPE = 'executions';

const MAX_BODY_BYTES = 32 * 1024;

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? '';
  return token.length >= 16 ? token : null;
}

export function hashAutomationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export type AutomationAuth = {
  admin: ReturnType<typeof createAdminClient>;
  userId: string;
  tokenId: string;
};

/**
 * Authenticates an automation bearer token against the hash table and applies
 * the shared rate limits. Returns either auth context or a ready response.
 */
export async function authenticateAutomationRequest(
  req: Request,
): Promise<{ auth: AutomationAuth } | { response: Response }> {
  const token = bearerToken(req);
  if (!token) {
    return { response: jsonResponse({ error: 'Missing or invalid Authorization bearer token.' }, 401) };
  }
  const limited = guardTokenRequest(req, EXECUTION_SCOPE, token);
  if (limited) return { response: limited };

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { response: jsonResponse({ error: 'Execution API is not configured.' }, 503) };
  }

  const { data: tokenRow } = await admin
    .from('automation_tokens')
    .select('id, user_id, enabled')
    .eq('token_hash', hashAutomationToken(token))
    .maybeSingle();

  if (!tokenRow || !tokenRow.enabled) {
    recordTokenMiss(req, EXECUTION_SCOPE);
    return { response: jsonResponse({ error: 'Invalid token.' }, 401) };
  }

  // Best-effort usage marker; never blocks the request.
  await admin
    .from('automation_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenRow.id);

  return { auth: { admin, userId: tokenRow.user_id as string, tokenId: tokenRow.id as string } };
}

export async function readJsonObject(req: Request): Promise<{ body: Record<string, unknown> } | { response: Response }> {
  const contentLength = Number(req.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return { response: jsonResponse({ error: 'Request body too large.' }, 413) };
  }
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { response: jsonResponse({ error: 'Could not read request body.' }, 400) };
  }
  if (text.length > MAX_BODY_BYTES) {
    return { response: jsonResponse({ error: 'Request body too large.' }, 413) };
  }
  if (!text.trim()) return { body: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { response: jsonResponse({ error: 'Body must be valid JSON.' }, 400) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { response: jsonResponse({ error: 'Body must be a JSON object.' }, 400) };
  }
  return { body: parsed as Record<string, unknown> };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function cleanOptionalText(value: unknown, field: string, max: number): { value: string | null } | { error: string } {
  if (value === undefined || value === null) return { value: null };
  if (typeof value !== 'string') return { error: `${field} must be a string.` };
  const trimmed = value.trim();
  if (!trimmed) return { value: null };
  if (trimmed.length > max) return { error: `${field} must be ${max} characters or fewer.` };
  return { value: trimmed };
}

/**
 * Accepts an ISO-8601 instant with an explicit timezone (`Z` or ±hh:mm) and
 * normalizes it to UTC. Rejects ambiguous local date-times.
 */
export function parseIsoUtc(value: unknown, field: string): { value: string } | { error: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { error: `${field} must be an ISO-8601 timestamp with timezone (for example 2026-12-26T10:00:00Z).` };
  }
  const raw = value.trim();
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms) || !/(Z|[+-]\d{2}:\d{2})$/i.test(raw)) {
    return { error: `${field} must be an ISO-8601 timestamp with timezone (for example 2026-12-26T10:00:00Z).` };
  }
  return { value: new Date(ms).toISOString() };
}

export function parseBoundedText(value: unknown, field: string, min: number, max: number): { value: string } | { error: string } {
  if (typeof value !== 'string') return { error: `${field} must be a string.` };
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    return { error: `${field} must be ${min}-${max} characters.` };
  }
  return { value: trimmed };
}

export function methodNotAllowed(allow: string): Response {
  return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
    status: 405,
    headers: { Allow: allow, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
