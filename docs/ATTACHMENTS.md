# Attachments & photo storage — implementation plan

Status: **phases 2–6 implemented and live (2026-12-20)** — private bucket, metadata table/RLS, upload/gallery/lightbox/delete UI for tasks, events and goals, quota warnings, Data-page usage/delete-all, ZIP archive export with EXIF/GPS toggle, token-gated share-link attachments with per-link EXIF/GPS toggle, and the orphan-cleanup script. Only manual browser/iPhone HEIC verification (and the broader all-feature guide #17) remains open. Tracked in GitHub issue #22.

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
- **Client-side derivatives** instead of Supabase Image Transformations (Pro-only, metered): upload the **original bytes untouched** (CST is the primary archive, so EXIF/GPS is preserved), plus a 320 px thumbnail and a max-2048 px display copy generated in the browser. The display copy is only for fast previews, never the archive master.
- **EXIF is a sharing/export choice**: the archive export and share UI get an "include photo metadata (EXIF/GPS)" toggle. Server-side `sharp` (already present as a Next.js optional dependency) produces a stripped copy on demand when the option is off.

### Free-plan envelope (verified 2026-12-19)

- 1 GB file storage, 5 GB egress + 5 GB cached egress.
- Max 50 MB per file globally; we will set a lower bucket limit.
- Image transformations are **not** included on Free (Pro only, 100/month then $5 per 1,000) — hence client-side thumbnails.
- No bucket exists on the project today (`/storage/v1/bucket` returned `[]`).

## Data model

```sql
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  goal_id uuid references public.goals(id) on delete cascade,
  storage_path text not null unique,      -- user_id/<entity>/<uuid>.<ext>; original, untouched
  thumb_path text,                        -- client-generated 320px preview (EXIF stripped)
  display_path text,                      -- client-generated max-2048px preview (EXIF stripped)
  file_name text not null,                -- original name, display only
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),  -- original bytes
  thumb_bytes bigint,
  display_bytes bigint,
  width int,
  height int,
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, event_id, goal_id) = 1)
);
```

- Indexes: `(user_id, created_at desc)`, `(task_id)`, `(event_id)`, `(goal_id)`.
- RLS: owner-only `select/insert/update/delete` on `user_id = auth.uid()`; insert also verifies the linked task/event/goal belongs to the same user.
- All three owners (`task_id`, `event_id`, `goal_id`) are wired in v1; exactly one is set per attachment.
- Quota usage counts originals **and** stored derivatives (`size_bytes + thumb_bytes + display_bytes`).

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

## Implementation notes (live 2026-12-20)

- Migration `20261220020000_attachments.sql` is applied on the linked project. It creates the private `attachments` bucket (10 MiB/file; `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `application/pdf`), the `attachments` table + indexes + owner RLS, and `storage.objects` policies scoped to the first path segment = `auth.uid()`. Insert also requires the linked task/event/goal to belong to `auth.uid()`; `check (num_nonnulls(task_id, event_id, goal_id) = 1)` enforces exactly one owner.
- Client code lives in `src/features/attachments/`:
  - `lib.ts` — pure validation/limits/path/usage helpers.
  - `image.ts` — browser-only derivative generation (320px thumb + 2048px display, WebP q≈0.8/0.82, JPEG fallback). Originals stay untouched; GIFs skip derivatives so animation survives.
  - `api.ts` — Storage upload/remove, metadata insert/delete, signed URL helpers. Order: upload original + derivatives first, insert metadata row last; any failure removes already-uploaded objects.
  - `hooks/useAttachments.ts` — one per-user metadata load (all entities), sequential multi-file upload with per-file validation + quota check (originals + derivatives), delete/delete-for-entity/delete-all.
  - `components/AttachmentSection.tsx` — gallery (first 4 + `+N`), lightbox with prev/next/Escape, view/download original, delete confirmation; file picker, drag-and-drop, clipboard paste, mobile camera input (`capture="environment"`), per-file errors, quota warning at 80%.
  - `components/StagedFilesPicker.tsx` — stages files before a new task/event/goal exists; uploaded right after insert.
  - `components/AttachmentUsageCard.tsx` — `/data` usage bar, originals vs previews breakdown, delete-all attachments.
- Wired into `TasksView` (add form, open rows, edit mode, done rows), `TimelineView` (event capture form + event rows), `GoalsView` (add form, rows, edit mode). Deleting a task/event/goal in those views removes attachment objects first, then the entity; if an object deletion fails the view shows an error and keeps the entity so no object is silently orphaned.
- Telemetry: `attachment.upload`, `attachment.view`, `attachment.delete` (counts only; added to `features.ts` and `docs/TELEMETRY.md`).
- Live RLS matrix verified 2026-12-20 with two temporary users, all 29 checks passed: bucket is private with 10 MiB cap and allowed MIME list; bucket rejects `text/plain` and >10 MiB; A uploads/signs/downloads own object and gets 200; public bucket URL is 400; B sees 0 metadata rows, cannot update/delete A's row, cannot insert rows linking A's entities or impersonating A, cannot upload into A's folder, cannot sign A's object, and delete does not remove A's object; exactly-one-owner and owner checks reject malformed rows; A can attach to own task/event/goal; task delete cascades metadata; A can delete own storage object. Temporary users and objects cleaned up.
- **Phase 5 (archive + sharing) live:**
  - `/api/export/[token]` JSON now includes the `attachments` metadata dataset (metadata only — no binaries). `?format=zip` streams a ZIP (`src/lib/server/zip.ts`, STORE streaming writer) containing `contextswitchtracker.json` + `attachments/<tasks|events|goals>/<entity-id>/<attachment-id>-<name>`. Archive default includes originals untouched; `?strip_exif=1` strips image EXIF/GPS server-side with `sharp` (auto-oriented, GIF stays animated, PDF unchanged). `&datasets=...` limits the manifest and bundled files; missing/failed entries go into `ATTACHMENT_ERRORS.txt` inside the ZIP and are logged.
  - Data page has an **Archive (ZIP: JSON + photos/PDFs)** card with an **Include photo metadata (EXIF/GPS)** checkbox (default on) and a download link; curl docs show `?format=zip` / `?format=zip&strip_exif=1`.
  - Migration `20261220030000_share_attachments.sql` adds `calendar_shares.include_exif boolean not null default false` (share links default to strip). Share-link ICS adds `ATTACH;FMTTYPE=<mime>:<url>` lines pointing at token-gated `/api/calendar/share/[token]/attachments/[id]` URLs — only for fully transparent (`full`) items after link × day × task lights; partial/busy items, goals, disabled/invalid tokens and redacted days get no links and 404 on direct download. The attachment route re-checks link enabled + current item transparency on every request (so revocation/redaction takes effect immediately), serves images with EXIF/GPS stripped unless `include_exif` is on, leaves PDFs unchanged, and is rate-limited separately.
  - Share links UI has a per-link **Include photo metadata (EXIF/GPS)** checkbox (default off) with a note that attachments only follow fully transparent (green) items. Personal feed and one-off schedule exports still carry no attachments/binaries.
  - Telemetry remains counts-only; public token/share routes are never tracked.
- **Phase 6 (hardening + docs) live:**
  - `scripts/cleanup-orphan-attachments.mjs` (`npm run cleanup:attachments`, dry-run by default; `--apply`; optional `--user <uuid>`) scans the private bucket + metadata rows, reports/deletes orphan objects (no metadata) and broken metadata rows (original object missing) in chunks. Reads service-role env from `.env.local`/environment; never browser-side.
  - Live verification 2026-12-20: phase 5 HTTP integration **72/72 checks passed** (export JSON metadata, default ZIP byte-identical originals + manifest, stripped ZIP has no EXIF marker + PDF unchanged + tasks filter only task files and omits non-task attachments, unknown token 404, share ICS 3 ATTACH lines only for green items, default share download strips EXIF/valid JPEG, `include_exif` returns original byte-identical, PDF unchanged, partial/busy-task/busy-day/goal/no-task/no-event/wrong-token/invalid-id/disabled share downloads 404, disabling share cuts off immediately and re-enabling restores). ZIPs passed Python `zipfile.testzip`; sharp stripping tested for JPEG/PNG/WebP/GIF. Cleanup script fixture test passed (dry-run then `--apply` removed 1 orphan object + 1 broken metadata row, kept referenced object/row). `tsc`, `eslint`, `next build` clean.
- Pending: manual browser drag/drop/paste/camera/lightbox/HEIC check on a real iPhone (cannot be automated here); full all-feature user guide remains tracked in #17.

## Upload / delete flows

```mermaid
flowchart TD
  A["Pick / drop / paste / camera"] --> B{"Type + size + quota OK?"}
  B -->|no| C["Inline error; nothing uploaded"]
  B -->|yes| D["Image: keep original bytes (EXIF intact); make 320px thumb + 2048px display copy (EXIF stripped)"]
  D --> E["Upload original to user_id/entity/uuid.ext"]
  E --> F["Upload thumb + display copies"]
  F --> G["Insert attachments row"]
  G -->|ok| H["Signed URLs for gallery + telemetry attachment.upload"]
  G -->|fail| I["Best-effort remove uploaded objects"]
  H --> J["Delete: remove storage objects then metadata row"]
  J --> K["cleanup:attachments --apply reconciles leftovers (orphans / missing originals)"]
```

- Validate client-side **and** rely on bucket MIME/size limits; never trust the extension.
- Object path uses UUIDs only (`<user_id>/<task_id>/<uuid>.<ext>`), so no path traversal and no filename guessing.
- If metadata insert fails, remove the uploaded object.
- Deleting a task cascades metadata rows but **not** objects (Postgres cannot call Storage); `removeTask`/event/goal deletes remove objects first, plus the service-role-only cleanup script (`npm run cleanup:attachments`) reconciles leftovers.
- A failed upload never leaves a half-visible row: object first, row second.

## UI (v1: tasks, events, goals)

- Reusable `AttachmentSection` component (`entity: task | event | goal`) used by the task editor/list, timeline event rows and goal rows.
- **Add:** "Attach photos / files" button, drag-and-drop, paste from clipboard (screenshots), and a mobile "Take photo" input (`accept="image/*" capture="environment"`). New tasks/events/goals stage files and upload after the row exists.
- **Gallery:** up to 4 thumbnails per row with `+N`; click opens a lightbox with signed URL, filename, size, download and delete.
- **Edit mode:** add/remove attachments without leaving the editor.
- **States:** upload progress, per-file errors (too large/type), quota warning at 80 %, empty state, retry.
- **Accessibility:** `alt` = filename, focusable buttons, no colour-only status.

## Privacy & security rules

- Private bucket only; no public URLs, no third-party scripts/CDN.
- Owner-only RLS on metadata **and** storage objects; signed URLs expire in 5 minutes.
- **Originals keep EXIF/GPS** because CST is the primary archive. Preview derivatives are EXIF-stripped so the UI does not leak metadata accidentally.
- **Sharing/export choice:** every share/export surface has "Include photo metadata (EXIF/GPS)". Archive default = **include** (preserve everything); share default = **exclude** (strip server-side with `sharp`). The choice is explicit, never silent.
- Attachments are **not** embedded in ICS feeds (calendar clients cannot carry binaries). Share links get token-gated attachment URLs/`ATTACH` entries with the same privacy level as the item; JSON/ZIP export bundles bytes.
- **Archive export:** `/api/export/[token]` serves the attachment archive (`?format=zip`) plus metadata; `?strip_exif=1` serves stripped copies. Metadata-only JSON remains available for scripts.
- Per-user quota + per-file cap enforced client-side and by the bucket; show usage on `/data`.
- Telemetry: counts only (`attachment.upload`, `attachment.delete`, `attachment.view`); no filenames, MIME types, sizes or contents.

## Limits (agreed)

| Setting | Value | Notes |
|---|---|---|
| Per file | **10 MB** | Bucket + client; Vikunja defaults to 20 MB. |
| Per user | **500 MB soft cap** | Leaves headroom in the 1 GB Free tier; configurable constant. |
| Types | JPEG, PNG, WebP, GIF, PDF | iOS picker converts HEIC to JPEG when `accept` excludes HEIC; verify on iPhone. |
| Video | out of scope v1 | Egress/storage cost. |
| Originals | untouched, up to 10 MB | Archive master; EXIF/GPS preserved. |
| Derivatives | 320 px thumb + max 2048 px display copy | Client-side WebP q≈0.82; EXIF stripped. |

Estimated: originals dominate — 500 MB/user is roughly 50–100 phone photos at full size, plus ~10–20 % for derivatives. The quota is a soft cap with warnings at 80 %; raise it only with a paid Supabase plan.

## Phases

1. **Plan + decisions** (this doc, #22) — done 2026-12-20: tasks + events + goals, images + PDF, 10 MB/file, 500 MB/user, originals preserved, client-side derivatives, explicit EXIF choice on share/export.
2. **Schema + storage** — done: migration `20261220020000_attachments.sql` applied 2026-12-20; live RLS matrix passed 29/29.
3. **Core UI** — done: reusable `AttachmentSection` in tasks, events and goals (picker/drop/paste/camera, derivatives, gallery/lightbox, delete; staged files for new rows).
4. **Quota + data page** — done: per-user usage/warnings at 80%/full, `/data` usage card + delete-all attachments; entity deletes remove objects first.
5. **Archive + sharing** — done: JSON metadata + streaming ZIP bundle from `/api/export/[token]?format=zip`, `strip_exif=1`, token-gated share-link attachments/`ATTACH` entries, per-link and archive EXIF/GPS toggles; live integration 72/72.
6. **Hardening + docs** — done: orphan cleanup script, upload/delete/export live tests, ARCHITECTURE + README + this doc, user guide section below; only manual browser/iPhone HEIC verification remains (plus full guide #17).

## Using attachments (user guide)

**Add files**
- **New task/event/goal:** before saving, pick photos/PDFs in the *Photos / PDFs* field on the add form; files are staged and uploaded right after the row is created (if an upload fails, the row stays and the error is shown).
- **Existing task/event/goal:** open *Edit*, use **Attach files**, or drag files onto the attachments box, paste a screenshot from the clipboard, or use **Take photo** on a phone. Allowed: JPEG, PNG, WebP, GIF, PDF up to **10 MB/file**; total per user **500 MB** (warning at 80%). iOS converts HEIC to JPEG through the picker.
- Rows show up to 4 thumbnails + `+N`; click any thumbnail to open the lightbox (←/→, Esc, download original, delete with confirmation).

**Privacy & originals**
- Every upload is private (private bucket, owner RLS, 5-minute signed URLs). Originals are kept **untouched with EXIF/GPS**; thumbnails and display previews are EXIF-stripped derivatives generated in your browser.
- Deleting a file removes its stored objects and metadata. Deleting a task/event/goal removes its attachment objects first; if that fails the entity is kept and an error is shown.

**Back up / archive (`Data` page)**
- **Attachment storage** card: usage bar (originals vs previews), delete-all attachments.
- **Archive (ZIP: JSON + photos/PDFs):** tick/untick **Include photo metadata (EXIF/GPS)** (on by default for archives) and click **Download ZIP archive**. Unticked = EXIF/GPS stripped server-side. The JSON endpoint stays metadata-only (`attachments` rows) for scripts; `?format=zip` adds the files.
- Orphan files/rows can be reconciled by the operator with `npm run cleanup:attachments` (dry run) then `npm run cleanup:attachments -- --apply` (or `npm run cleanup:attachments -- --user <uuid> --apply`).

**Share links (`Calendar → Share / export`)**
- Attachments are shared only on **fully transparent (green)** items (share link light × day light × task light = full). Yellow/red items carry no attachment links and direct URLs return 404.
- Each share link has **Include photo metadata (EXIF/GPS)** (off by default: photos are stripped server-side, PDFs unchanged). Recipients see `ATTACH` links in the ICS feed; disabling/rotating the link or redacting the item cuts off downloads immediately. One-off schedule exports and the personal feed do not include attachments.

## Test plan

- Pure tests (jiti): validation (type/size), path builder, quota sum, image-name/extension mapping, formatBytes.
- Live RLS matrix (like telemetry #16): user A uploads; B cannot list, sign, download or delete A's object; direct private URL fails; metadata rows are owner-only; deleting a task cascades rows; deleting an attachment removes the object; temp users/objects cleaned up.
- Live phase 5/6 integration (2026-12-20): export JSON + ZIP + `strip_exif=1` + dataset filter, share ICS attachment visibility, token-gated attachment downloads (strip/include, PDF, denials, revocation), cleanup script fixture; 72/72 HTTP checks + cleanup script checks passed.
- Manual: add from file picker, drag-drop, clipboard paste, iPhone camera/HEIC, large file rejection, quota warning, lightbox/download/delete, build/lint/typecheck. **(browser/iPhone pass still to be done by Ahmet)**

## Decisions (answered by Ahmet, 2026-12-20)

1. **Scope v1:** tasks + events + goals.
2. **Allowed files:** images + PDF.
3. **Limits:** 10 MB/file, 500 MB/user.
4. **EXIF/archive:** keep originals untouched (EXIF/GPS preserved) — CST is the primary archiving channel. Provide an explicit include/remove-EXIF option when sharing/exporting; archive defaults to include, share defaults to strip.
5. **Images:** client-side derivatives + iOS picker conversion; no HEIC transcoder dependency in v1.
6. **Sharing/export:** attachments are included in archive export and token-gated share links, with the EXIF choice above. ICS feeds still carry no binaries.
7. **Thumbnails:** client-side (no Supabase Pro transforms).

Remaining implementation choice: ZIP archive streaming (service-role route, rate-limited) vs. per-file endpoints. Recommendation: a single ZIP endpoint with `?strip_exif=1` and dataset filters, because "archive" is the primary use.

## Sources

- Vikunja configuration: <https://vikunja.io/docs/config-options/> (`files.type`, `files.s3.*`, `files.maxsize`, `service.enabletaskattachments`).
- Vikunja file handling: <https://github.com/go-vikunja/vikunja/blob/main/pkg/files/filehandling.go>.
- Supabase Storage access control: <https://supabase.com/docs/guides/storage/security/access-control>.
- Supabase bucket creation/restrictions: <https://supabase.com/docs/guides/storage/buckets/creating-buckets>.
- Supabase upload limits: <https://supabase.com/docs/guides/storage/uploads/file-limits>.
- Supabase image transformations (Pro-only): <https://supabase.com/docs/guides/storage/serving/image-transformations>.
- Supabase pricing: <https://supabase.com/pricing>.
