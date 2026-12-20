#!/usr/bin/env node
/**
 * Reconciles the private `attachments` Storage bucket with the `attachments`
 * metadata table (service-role only).
 *
 * Cleans up:
 *  - orphan objects: uploaded files under the bucket that no metadata row references
 *    (e.g. after a failed metadata insert or an entity cascade delete);
 *  - broken metadata rows: rows whose original object no longer exists in Storage.
 *
 * Dry run by default. Pass --apply to delete, optionally scoped to one user:
 *
 *   npm run cleanup:attachments                 # dry run, all users
 *   npm run cleanup:attachments -- --apply       # delete orphans (all users)
 *   npm run cleanup:attachments -- --user <uuid> --apply
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from the
 * environment or .env.local. Never run this from the browser or with the anon key.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const BUCKET = 'attachments';
const PAGE = 1000;
const DELETE_CHUNK = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadEnvFile() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile('.env.local');
    } catch {
      // no .env.local; fall through to the explicit error below
    }
  }
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  // Minimal fallback for older Node versions.
  try {
    const text = readFileSync('.env.local', 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // ignore; checked below
  }
}

function parseArgs(argv) {
  const opts = { apply: false, user: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') opts.apply = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--user') {
      opts.user = argv[i + 1] ?? null;
      i++;
    } else if (arg.startsWith('--user=')) opts.user = arg.slice('--user='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (opts.user && !UUID_RE.test(opts.user)) throw new Error('--user must be a user UUID');
  return opts;
}

async function listAllObjects(admin, prefix) {
  const objects = [];
  const queue = [prefix ? `${prefix.replace(/\/+$/, '')}/` : ''];
  while (queue.length > 0) {
    const folder = queue.shift();
    let offset = 0;
    for (;;) {
      const { data, error } = await admin.storage.from(BUCKET).list(folder, {
        limit: PAGE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw new Error(`list storage://${BUCKET}/${folder}: ${error.message}`);
      const entries = data ?? [];
      for (const entry of entries) {
        if (!entry.name) continue;
        const full = folder ? `${folder}${entry.name}` : entry.name;
        // Folder entries have a null/absent id; objects have an id.
        if (!entry.id) queue.push(`${full}/`);
        else objects.push(full);
      }
      if (entries.length < PAGE) break;
      offset += PAGE;
    }
  }
  return objects;
}

async function listAllRows(admin, userId) {
  const rows = [];
  let from = 0;
  for (;;) {
    let query = admin.from('attachments').select('id,user_id,storage_path,thumb_path,display_path').order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (userId) query = query.eq('user_id', userId);
    const { data, error } = await query;
    if (error) throw new Error(`select attachments: ${error.message}`);
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return rows;
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node scripts/cleanup-orphan-attachments.mjs [--dry-run] [--apply] [--user <uuid>]');
    console.log('Default is a dry run; pass --apply to delete orphan objects and broken metadata rows.');
    return;
  }
  loadEnvFile();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (set env or .env.local)');
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: bucket, error: bucketError } = await admin.storage.getBucket(BUCKET);
  if (bucketError || !bucket) throw new Error(`Bucket "${BUCKET}" not found: ${bucketError?.message ?? 'missing'}`);

  const rows = await listAllRows(admin, opts.user);
  const objects = await listAllObjects(admin, opts.user ? `${opts.user}/` : '');
  const objectSet = new Set(objects);

  const referenced = new Set();
  const brokenRows = [];
  for (const row of rows) {
    if (row.storage_path) referenced.add(row.storage_path);
    if (row.thumb_path) referenced.add(row.thumb_path);
    if (row.display_path) referenced.add(row.display_path);
    if (!row.storage_path || !objectSet.has(row.storage_path)) brokenRows.push(row);
  }
  const orphanObjects = objects.filter((path) => !referenced.has(path));

  console.log(`Bucket: ${BUCKET} (${bucket.public ? 'PUBLIC' : 'private'})${opts.user ? ` · user ${opts.user}` : ''}`);
  console.log(`Metadata rows scanned: ${rows.length}`);
  console.log(`Stored objects scanned: ${objects.length}`);
  console.log(`Orphan objects (no metadata row): ${orphanObjects.length}`);
  for (const path of orphanObjects.slice(0, 20)) console.log(`  object  ${path}`);
  if (orphanObjects.length > 20) console.log(`  … and ${orphanObjects.length - 20} more`);
  console.log(`Broken metadata rows (original object missing): ${brokenRows.length}`);
  for (const row of brokenRows.slice(0, 20)) console.log(`  row     ${row.id} · ${row.storage_path}`);
  if (brokenRows.length > 20) console.log(`  … and ${brokenRows.length - 20} more`);

  if (orphanObjects.length === 0 && brokenRows.length === 0) {
    console.log('Nothing to clean up.');
    return;
  }
  if (!opts.apply) {
    console.log('Dry run: nothing deleted. Re-run with --apply to remove the entries listed above.');
    return;
  }

  let removedObjects = 0;
  for (const batch of chunks(orphanObjects, DELETE_CHUNK)) {
    const { data, error } = await admin.storage.from(BUCKET).remove(batch);
    if (error) throw new Error(`remove objects failed: ${error.message}`);
    removedObjects += Array.isArray(data) ? data.length : batch.length;
  }
  let removedRows = 0;
  for (const batch of chunks(brokenRows.map((row) => row.id), DELETE_CHUNK)) {
    const { data, error } = await admin.from('attachments').delete().in('id', batch).select('id');
    if (error) throw new Error(`delete metadata rows failed: ${error.message}`);
    removedRows += data?.length ?? 0;
  }
  console.log(`Deleted ${removedObjects} orphan object(s) and ${removedRows} broken metadata row(s).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
