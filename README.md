# contextswitchtracker

Set goals, track progress, manage interruptions!

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Supabase (Postgres + Auth + RLS)

## Setup

1. Install dependencies: `npm install`
2. Copy env: `cp .env.example .env.local` and fill Supabase URL + anon key.
3. Apply migrations: `supabase db push` (requires linked project) or run SQL in `supabase/migrations/`.
4. Run dev server: `npm run dev`

## Supabase

- New project named `contextswitchtracker`.
- Auth: email/password.
- RLS enabled on all tables; data scoped to `auth.uid()`.

## Secrets

Never commit `.env*`. Only `.env.example` is tracked.
