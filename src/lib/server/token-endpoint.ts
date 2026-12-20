// Server-only module (uses node:crypto); import from route handlers only.
import { createHash } from 'node:crypto';

/**
 * Best-effort, in-memory fixed-window rate limiting for the public
 * token-authenticated endpoints (calendar feed, data export).
 *
 * Limitations (documented in README): counters live in the server process, so
 * on serverless hosting (Vercel) each warm instance has its own counters and
 * they reset on cold start. It still stops naive hammering and token guessing
 * from a single client; use a shared store (e.g. Upstash/Redis) or the host's
 * firewall rules for hard guarantees.
 */

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

const WINDOW_MS = 10 * 60 * 1000;
export const LIMITS = {
  /** All requests from one IP to token endpoints. */
  perIp: 120,
  /** Requests for one valid token (calendar apps poll every 15 min to a few hours). */
  perToken: 60,
  /** Unknown/disabled tokens from one IP (token guessing). */
  missesPerIp: 20,
} as const;

function prune(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, b] of buckets) if (b.resetAt <= now) buckets.delete(key);
}

function bucket(key: string, now: number): Bucket {
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(key, b);
  }
  return b;
}

/** Increments and returns whether the key is still within its limit. */
function hit(key: string, limit: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  prune(now);
  const b = bucket(key, now);
  b.count += 1;
  return { ok: b.count <= limit, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
}

function peek(key: string, limit: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) return { ok: true, retryAfter: 0 };
  return { ok: b.count < limit, retryAfter: Math.ceil((b.resetAt - now) / 1000) };
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

/** Public origin (`https://host`) for links embedded in responses (ICS ATTACH etc.). */
export function requestOrigin(req: Request): string {
  const url = new URL(req.url);
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const proto = forwardedProto || url.protocol.replace(/:$/, '');
  const host = forwardedHost || req.headers.get('host')?.trim() || url.host;
  return `${proto}://${host}`;
}

/** Short, non-reversible token fingerprint for logs and rate-limit keys. Never log the token itself. */
export function tokenFingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 12);
}

function tooMany(retryAfter: number) {
  return new Response('Too many requests', {
    status: 429,
    headers: { 'Retry-After': String(Math.max(1, retryAfter)), 'Cache-Control': 'no-store' },
  });
}

/**
 * Call before looking the token up. Returns a 429 response when the caller is
 * over a limit, otherwise null.
 */
export function guardTokenRequest(req: Request, scope: string, token: string): Response | null {
  const ip = clientIp(req);
  const fp = tokenFingerprint(token);

  const misses = peek(`${scope}:miss:${ip}`, LIMITS.missesPerIp);
  if (!misses.ok) {
    console.warn(`[${scope}] rate limited (token misses) ip=${ip}`);
    return tooMany(misses.retryAfter);
  }
  const perIp = hit(`${scope}:ip:${ip}`, LIMITS.perIp);
  if (!perIp.ok) {
    console.warn(`[${scope}] rate limited (ip) ip=${ip}`);
    return tooMany(perIp.retryAfter);
  }
  const perToken = hit(`${scope}:token:${fp}`, LIMITS.perToken);
  if (!perToken.ok) {
    console.warn(`[${scope}] rate limited (token) token=${fp}`);
    return tooMany(perToken.retryAfter);
  }
  return null;
}

/** Record an unknown/disabled token so repeated guessing from one IP gets blocked. */
export function recordTokenMiss(req: Request, scope: string) {
  hit(`${scope}:miss:${clientIp(req)}`, LIMITS.missesPerIp);
}

export function weakEtag(body: string): string {
  return `W/"${createHash('sha1').update(body).digest('base64url')}"`;
}
