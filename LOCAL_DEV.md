# Local Development Setup (isolated from production)

Goal: develop entirely in this folder without touching the production Supabase DB, Vercel, or GitHub.

## Env files (all gitignored)
- `.env.local` / `.env.development.local` — DEV creds (isolated Supabase dev project).
- `.env.production.local` — PROD creds (backed up from the original `.env.local`; used only by `npm run build`/`npm run start`).
- Next.js picks the right one by mode, so dev never reads prod creds.

## First-time setup

### 1. Create an isolated Supabase DEV project (recommended, no Docker needed)
1. Go to https://supabase.com → New project (free tier), name it e.g. `chicken-time-dev`.
2. Project Settings → API: copy `URL`, `anon public` key, `service_role` key into `.env.local` and `.env.development.local`.
3. Apply the schema: run all migrations in `supabase/migrations/` against the dev project. Easiest: `supabase link --project-ref <dev-ref>` then `supabase db push` (uses Supabase CLI, no Docker).
4. Never link to the production project ref (`nxvtfcfwvqfihqxmtgpc`).

### 2. (Optional) True local Supabase via Docker
Docker is not installed on this machine. If you install Docker Desktop:
```
supabase start          # spins up local Postgres/Auth/Storage/Realtime
supabase db reset       # applies migrations locally
```
Then point `.env.local` at `http://127.0.0.1:54321` with the keys printed by `supabase start`.
Note: Docker stores volumes outside this folder by default.

### 3. Stripe webhooks (dev)
```
stripe listen --forward-to localhost:3000/api/webhook
```
Paste the printed `whsec_...` into `STRIPE_WEBHOOK_SECRET` in `.env.local`.

### 4. Email in dev
Use a throwaway Gmail/app-password, or leave SMTP blank to skip sending.

### 5. npm cache stays in this folder
`.npmrc` sets `cache=.npm-cache` so nothing is written to the global npm cache.

## Running
```
npm install
npm run dev        # http://localhost:3000 (dev creds)
npm run build      # uses .env.production.local
npm run test       # Vitest, 532 tests
npm run lint
```

## Keeping prod / Vercel / GitHub untouched
- Do NOT push to the tracked branch; work on a local feature branch (`git checkout -b dev-local`).
- Do NOT run `vercel` deploy commands.
- `.env*` files are gitignored, so creds are never committed.
- Production creds live only in `.env.production.local` (local) and Vercel's dashboard.

## Files added by this setup
- `.env.production.local` (prod creds backup)
- `.env.development.local` (dev creds template)
- `.env.local` (dev creds, overwritten from prod)
- `.npmrc` (local npm cache)
- `LOCAL_DEV.md` (this file)
