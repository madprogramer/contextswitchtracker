/**
 * Browser-side feature-usage telemetry tracker (#13).
 *
 * - Opt-in: `configureTelemetry({ enabled: false })` is the default and makes
 *   `track()` a no-op. Nothing is sent or persisted while disabled.
 * - Events are coalesced per `(local day, feature)` and flushed as aggregate
 *   counts via the `increment_telemetry_event` RPC. No content is ever sent.
 * - Flushes are best-effort: failures keep the counts queued for a later try
 *   and never block the UI.
 */
import { createClient } from '@/lib/supabase/client';
import { toLocalDateString } from '@/lib/utils/date';
import { addPending, parsePending, pendingKey, subtractPending, type PendingEntry, type PendingMap } from './pending';

const STORAGE_KEY = 'cst.telemetry.pending.v1';
const FLUSH_DELAY_MS = 4000;
const MAX_DEFERRED = 200;

type Status = 'unknown' | 'enabled' | 'disabled';

let status: Status = 'unknown';
let currentUserId: string | null = null;
let pending: PendingMap = {};
let loadedFromStorage = false;
let deferred = new Map<string, PendingEntry>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;

function hasWindow() {
  return typeof window !== 'undefined';
}

function readStored(): PendingMap {
  if (!hasWindow()) return {};
  try {
    return parsePending(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
}

function writeStored(map: PendingMap) {
  if (!hasWindow()) return;
  try {
    if (Object.keys(map).length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage unavailable (private mode/quota): keep working in memory.
  }
}

function loadPending(): PendingMap {
  if (!loadedFromStorage && hasWindow()) {
    pending = readStored();
    loadedFromStorage = true;
  }
  return pending;
}

function setPending(next: PendingMap) {
  pending = next;
  writeStored(next);
}

/** Called by TelemetryProvider after reading `user_settings.telemetry_enabled`. */
export function configureTelemetry(opts: { enabled: boolean; userId: string | null }) {
  if (!hasWindow()) return;
  currentUserId = opts.userId;
  if (opts.enabled) {
    status = 'enabled';
    let next = loadPending();
    if (deferred.size > 0) {
      for (const entry of deferred.values()) next = addPending(next, entry.feature, entry.day, entry.count);
      deferred.clear();
    }
    setPending(next);
    scheduleFlush();
  } else {
    status = 'disabled';
    deferred.clear();
    loadedFromStorage = true;
    setPending({});
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }
}

function scheduleFlush() {
  if (!hasWindow() || status !== 'enabled' || flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushTelemetry();
  }, FLUSH_DELAY_MS);
}

/**
 * Records one use of a feature by name. Callers must never pass content,
 * titles, URLs, tokens or ids — only constants from `features.ts`.
 */
export function track(feature: string) {
  if (!hasWindow() || status === 'disabled' || !feature) return;
  const day = toLocalDateString(new Date());
  if (status === 'unknown') {
    // Before the opt-in setting has loaded: keep in memory only; dropped if
    // telemetry turns out to be disabled.
    const key = pendingKey(day, feature);
    if (deferred.size < MAX_DEFERRED || deferred.has(key)) {
      const existing = deferred.get(key);
      if (existing) existing.count += 1;
      else deferred.set(key, { feature: feature.slice(0, 64), day, count: 1 });
    }
    return;
  }
  setPending(addPending(loadPending(), feature.slice(0, 64), day, 1));
  scheduleFlush();
}

/** Sends queued counts, one aggregate upsert per (day, feature). */
export function flushTelemetry(): Promise<void> {
  if (!hasWindow() || status !== 'enabled' || !currentUserId) return Promise.resolve();
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const snapshot = Object.values(loadPending()).filter((e) => e.count > 0);
    if (snapshot.length === 0) return;
    const supabase = createClient();
    const succeeded: PendingMap = {};
    for (const entry of snapshot) {
      const { error } = await supabase.rpc('increment_telemetry_event', {
        p_feature: entry.feature,
        p_day: entry.day,
        p_count: entry.count,
      });
      if (error) {
        // Keep this and remaining counts queued; retry on the next flush.
        break;
      }
      succeeded[pendingKey(entry.day, entry.feature)] = entry;
    }
    if (Object.keys(succeeded).length > 0) {
      // Subtract only what was sent; events tracked during the flush stay queued.
      setPending(subtractPending(loadPending(), succeeded));
    }
  })();
  return inFlight.finally(() => {
    inFlight = null;
  });
}

/** Clears the local queue (used by "delete all telemetry"). */
export function clearPendingTelemetry() {
  deferred.clear();
  loadedFromStorage = true;
  setPending({});
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

/** Test helper: resets module state. */
export function resetTelemetryStateForTests() {
  status = 'unknown';
  currentUserId = null;
  pending = {};
  loadedFromStorage = false;
  deferred = new Map();
  inFlight = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}

export function telemetryStatusForTests() {
  return { status, userId: currentUserId, pending: loadPending(), deferred: new Map(deferred) };
}
