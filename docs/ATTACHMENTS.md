# Attachments & photo storage — implementation plan

Status: **planned (not implemented)**. Tracked in GitHub issue #22. Nothing in this document is live yet.

## Why

contextswitchtracker has no way to keep the receipt, screenshot, whiteboard photo or PDF that belongs to a task/event. Ahmet: "One more critical feature I am missing is photos / blob storage."

## How Vikunja does it

Vikunja (the self-hosted task app this project borrows task ideas from) treats attachments as **task attachments**:

- Binary files are stored in a pluggable backend configured by `files.type`: `local` (default, `files.basepath`) or `s3` (any S3-compatible service such as AWS S3, MinIO, Backblaze B2).
- `files.s3` takes `endpoint`, `bucket`, `region`, `accesskey`, `secretkey`, optional path-style addressing and an unsigned-payload workaround.
- Upload size is capped by `files.maxsize` (default `20MB`) and attachments can be disabled with `service.enabletaskattachments`.
- Metadata (`TaskAttachment`: task, file, name, size, MIME, timestamps) lives in the database; the binary is stored under an opaque file ID (not the user filename).
- MIME type and size are validated server-side from the actual bytes; the bucket does **not** need to be public because Vikunja serves files through its own API.
- Attachment bytes are not part of CalDAV/ICS sync; only task metadata syncs.

So: **DB metadata + private object storage + app-controlled downloads**, not a public bucket.

## Supabase equivalent (recommended)

Supabase Storage is S3-backed and already part of the stack. We do not need a new provider or a server to proxy files:

```mermaid
flowchart LR
  U["Browser (signed-in user)"] -->|"upload with session JWT"| S["Supabase Storage bucket 'attachments' (private)"]
  U -->|"insert metadata row"| DB[("Postgres: attachments")]
  U -->|"createSignedUrl(60-300s)"| S
  S -->|"short-lived signed URL"| U
  U -->|"RLS: auth.uid() = user_id"| DB
```

- **Private bucket** (never public): files are only reachable through RLS-authorized requests or short-lived signed URLs.
- **Storage RLS on `storage.objects`**: each user can only insert/select/delete objects whose first path segment is their `auth.uid()`.
- **Metadata table `attachments`** with owner-only RLS, linked to the owning task/event/goal and cascading on delete.
- **No service-role key in the browser**; no third-party CDN or script.
- **Signed URLs** (5 minutes) generated on demand for thumbnails/lightbox/download; never stored in the DB.
- **Client-side image processing** instead of Supabase Image Transformations (Pro-only, metered): re-encode to max 2048 px WebP/JPEG at ~0.82 quality and generate a 320 px thumbnail before upload. This also **strips EXIF/GPS** by default.

### Free-plan envelope (verified 2026-12-19)

- 1 GB file storage, 5 GB egress + 5 GB cached egress.
- Max 50 MB per file globally; we will set a lower bucket limit.
- Image transformations are **not** included on Free (Pro only, 100/month then $5 per 1,000) — hence client-side thumbnails.
- No bucket exists on the project today (`/storage/v1/bucket` returned `[]`).

## Proposed data model

```sql
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete cascade,
  storage_path text not null unique,      -- user_id/<entity>/<uuid>.<ext>; no user filename
  thumb_path text,                        -- optional client-generated thumbnail
  file_name text not null,                -- original name, display only
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  width int,
  height int,
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, event_id, goal_id) = 1)
);
```

- Indexes: `(user_id, created_at desc)`, `(task_id)`, `(event_id)`, `(goal_id)`.
- RLS: owner-only `select/insert/update/delete` on `user_id = auth.uid()`; insert also verifies the linked task/event/goal belongs to the same user.
- Start with `task_id`; `event_id`/`goal_id` stay nullable so later phases need no table rewrite.

### Bucket + storage policies (migration)

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 10485760,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;

create policy "attachments insert own folder" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'attachments'
  and (storage.foldername(name))[1] = (select auth.jwt()->>'sub')
);

create policy "attachments read own" on storage.objects
for select to authenticated
using (bucket_id = 'attachments' and owner_id = (select auth.jwt()->>'sub'));

create policy "attachments delete own" on storage.objects
for delete to authenticated
using (bucket_id = 'attachments' and owner_id = (select auth.jwt()->>'sub'));
```

Bucket creation belongs in a new migration (`supabase db push` required). The same migration adds the `attachments` table, indexes, RLS and the storage policies.

## Upload / delete flows

```mermaid
flowchart TD
  A["Pick / drop / paste / camera"] --> B{"Type + size + quota OK?"}
  B -->|no| C["Inline error; nothing uploaded"]
  B -->|yes| D["Image: decode, downscale to 2048px, re-encode (EXIF stripped), make 320px thumb"]
  D --> E["Upload original to user_id/task_id/uuid.ext"]
  E --> F["Upload thumb (optional)"]
  F --> G["Insert attachments row"]
  G -->|ok| H["Signed URLs for gallery + telemetry attachment.upload"]
  G -->|fail| I["Best-effort remove uploaded objects"]
  H --> J["Delete: remove metadata row, then storage object; cleanup job reconciles orphans"]
```

- Validate client-side **and** rely on bucket MIME/size limits; never trust the extension.
- Object path uses UUIDs only (`<user_id>/<task_id>/<uuid>.<ext>`), so no path traversal and no filename guessing.
- If metadata insert fails, remove the uploaded object.
- Deleting a task cascades metadata rows but **not** objects (Postgres cannot call Storage); `removeTask` will delete objects first, plus a service-role-only cleanup script reconciles leftovers.
- A failed upload never leaves a half-visible row: object first, row second.

## UI (phase 1: tasks)

- **Add form / task row:** "Attach photos / files" button, drag-and-drop, paste from clipboard (screenshots), and a mobile "Take photo" input (`accept="image/*" capture="environment"`).
- **Gallery:** up to 4 thumbnails per task in the list with `+N`; click opens a lightbox with signed URL, filename, size, download and delete.
- **Edit mode:** add/remove attachments without leaving the task editor.
- **States:** upload progress, per-file errors (too large/type), quota warning at 80 %, empty state, retry.
- **Accessibility:** `alt` = filename, focusable buttons, no colour-only status.

## Privacy & security rules

- Private bucket only; no public URLs, no third-party scripts/CDN.
- Owner-only RLS on metadata **and** storage objects; signed URLs expire in 5 minutes.
- **EXIF/GPS stripped** by default via client re-encode; original file name kept only as display text.
- Attachments are **not** included in ICS feeds, share links or public token routes in v1 (calendar clients cannot fetch signed URLs).
- JSON export (`/api/export/[token]`): metadata only (no bytes, no signed URLs) in v1; opt-in attachment links can be a later, explicit decision.
- Per-user quota + per-file cap enforced client-side and by the bucket; show usage on `/data`.
- Telemetry: counts only (`attachment.upload`, `attachment.delete`, `attachment.view`); no filenames, MIME types, sizes or contents.

## Limits (recommended defaults)

| Setting | Recommendation | Notes |
|---|---|---|
| Per file | **10 MB** | Bucket + client; Vikunja defaults to 20 MB. |
| Per user | **500 MB soft cap** | Leaves headroom in the 1 GB Free tier; configurable constant. |
| Types | JPEG, PNG, WebP, GIF, PDF | iOS picker converts HEIC to JPEG when `accept` excludes HEIC; verify on iPhone. |
| Video | out of scope v1 | Egress/storage cost. |
| Images | max edge 2048 px, WebP q≈0.82, 320 px thumb | Client-side; EXIF stripped. |

Estimated: 500 re-encoded photos ≈ 200–300 MB plus ~15 MB thumbnails — comfortably inside 1 GB.

## Phases

1. **Plan + decisions** (this doc, #22) — confirm scope, types, limits, EXIF and sharing behaviour.
2. **Schema + storage** — migration for bucket, storage policies, `attachments` table + RLS; `supabase db push`.
3. **Task attachments UI** — upload (picker/drop/paste/camera), client compression + thumbnails, gallery/lightbox, delete.
4. **Quota + data page** — per-user usage, warnings, delete-all attachments, orphan cleanup script.
5. **More entities (optional)** — events and goals reuse the same table/bucket.
6. **Hardening + docs** — live RLS matrix with two temporary users, upload/delete/export tests, `docs/ATTACHMENTS.md` implementation notes, ARCHITECTURE flow, user guide (#17).

## Test plan

- Pure tests (jiti): validation (type/size), path builder, quota sum, image-name/extension mapping, formatBytes.
- Live RLS matrix (like telemetry #16): user A uploads; B cannot list, sign, download or delete A's object; direct private URL fails; metadata rows are owner-only; deleting a task cascades rows; deleting an attachment removes the object; temp users/objects cleaned up.
- Manual: add from file picker, drag-drop, clipboard paste, iPhone camera/HEIC, large file rejection, quota warning, lightbox/download/delete, build/lint/typecheck.

## Open decisions (need Ahmet)

1. **Scope v1:** tasks only (recommended) or tasks + events + goals at once?
2. **Allowed files:** images + PDF (recommended), images only, or any file?
3. **Limits:** 10 MB/file + 500 MB/user (recommended), 20 MB + 1 GB, or something else?
4. **EXIF:** always strip/re-encode (recommended) or keep originals untouched?
5. **Sharing/export:** keep attachments private and out of feeds/shares/JSON export (recommended) or expose signed links later?
6. **HEIC:** rely on the iOS picker converting to JPEG (recommended) or add a HEIC transcoder dependency?
7. **Thumbnails:** client-side (recommended on Free) or enable Supabase Image Transformations (Pro)?

## Sources

- Vikunja configuration: <https://vikunja.io/docs/config-options/> (`files.type`, `files.s3.*`, `files.maxsize`, `service.enabletaskattachments`).
- Vikunja file handling: <https://github.com/go-vikunja/vikunja/blob/main/pkg/files/filehandling.go>.
- Supabase Storage access control: <https://supabase.com/docs/guides/storage/security/access-control>.
- Supabase bucket creation/restrictions: <https://supabase.com/docs/guides/storage/buckets/creating-buckets>.
- Supabase upload limits: <https://supabase.com/docs/guides/storage/uploads/file-limits>.
- Supabase image transformations (Pro-only): <https://supabase.com/docs/guides/storage/serving/image-transformations>.
- Supabase pricing: <https://supabase.com/pricing>.
