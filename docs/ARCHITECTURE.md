# RALPH — Architecture (Stage 0)

_Every little milestone matters._

This is the Stage 0 discovery and architecture record: what exists, what was decided and why.
Progress against the roadmap lives in [PROGRESS.md](PROGRESS.md).

## 1. Discovery

| Item | Finding | Consequence |
|---|---|---|
| Repository | `~/Documents/Dev & Tools/Ralph` had a git repo with no commits and a Vite + React 18 `package.json` (no source files). | Replaced with the brief's Next.js stack. Nothing of value was lost (no source). |
| Node | No system Node; portable Node 20.20.2 at `~/.cashflow-deploy-tools/node-v20.20.2-darwin-arm64/bin`. | Next.js 16 needs ≥ 20.9 — OK. Prepend that dir to `PATH`. |
| Supabase | Free plan, 2-project limit already used (PracticePal, Command Centre). | **Decision (Shane, 2026-11-30):** RALPH shares the **PracticePal** project (`tfnlygofikamyoscdrik`, eu-west-1) in its own tables, functions (`ralph_private` schema) and storage bucket (`ralph-media`). Audit of PracticePal's RLS showed enabling anonymous sign-ins exposes nothing extra. |
| Hosting | Shane's other apps deploy to GitHub Pages via Actions; no Vercel account. | **Decision (Shane, 2026-11-30):** GitHub Pages at `https://luc1on.github.io/ralph/`. App is a fully static export (`output: 'export'`, `basePath: '/ralph'`). All trusted logic runs in Postgres, so no server runtime is needed. Moving to Vercel later needs only removing `output: 'export'` if desired. |
| Anonymous sign-ins | Must be switched on in the Supabase dashboard (not settable via SQL). | One-time manual step — see README. |

## 2. Stack

- **Next.js 16 (App Router) + React 19 + TypeScript 5.9**, static export.
- **Tailwind CSS 4** with design tokens as CSS variables; **shadcn/ui-style** components hand-written in `components/ui` (Radix Dialog/Slot, vaul drawer, cva) so nothing depends on the shadcn CLI.
- **Lucide** icons, **Recharts** charts, **date-fns + @date-fns/tz** for Europe/Dublin day boundaries, **sonner** toasts.
- **Supabase**: Postgres + RLS, anonymous Auth, Realtime (postgres_changes), Storage.
- Fonts self-hosted via Fontsource (Fraunces for display, Inter for UI) — builds need no network.

## 3. Folder structure

```
app/                 routes (all client-rendered; static export)
  (app)/             signed-in area: layout = AppShell + data provider
    page.tsx         Home
    log/             Daily Log
    development/     Training, socialisation, milestones
    insights/        Charts
    memories/        Photo journal
    settings/        Ralph's profile, household, invites, devices
  join/              Invitation landing (code in URL hash)
components/
  ui/                design-system primitives (Button, Card, Sheet, Chips, …)
  shell/             navigation, header, gates
  forms/             logging forms (meal, toilet, sleep, activity, training, memory, weight, reminder)
  …                  feature components
lib/                 supabase client, store + realtime, outbox, time, domain helpers
supabase/migrations/ SQL migrations (applied in order)
supabase/tests/      SQL test suite (runs in a rolled-back transaction)
scripts/             realtime two-client test, icon generator, static server
public/              manifest, service worker, icons, offline page
docs/                this file + PROGRESS.md
```

## 4. Data model

All household-owned tables have: `id uuid` PK, `household_id`, `created_at`, `created_by`, `updated_at`, `updated_by`.
Audit columns are **stamped by a trigger from `auth.uid()`**, never trusted from the client, and
`household_id`/`created_*` are immutable after insert. Timestamps are `timestamptz` (UTC); the UI
renders them in Europe/Dublin.

| Table | Purpose |
|---|---|
| `households` | "Ralph's Pack". |
| `household_members` | A person (Shane, Abbie): `display_name`, `role`. |
| `member_devices` | **Auth user → member** mapping. One person can have several devices. |
| `invitations` | Single-use, expiring, revocable invites (`kind = member`) and device links (`kind = device`). Only a SHA-256 hash of the code is stored. |
| `pets` | Ralph's profile (DOB, date joined, photo, food, daily goals, notes). |
| `activities` | Meal, toilet, sleep and activity logs. Category-specific fields in validated `details jsonb`; sleep uses `ended_at` (null = still asleep). |
| `training_skills` | Skills with 5-step status, introduced date, notes. Default 9 skills seeded. |
| `training_sessions` | Each practice: skill, duration, success (1–4). |
| `socialisation_experiences` | Checklist with 4 statuses. Default 10 items seeded. |
| `weight_records` | Weight history. |
| `memories` | Photo journal entries; `is_milestone` + `milestone_title` power the Milestones view. |
| `reminders` | Simple reminders with optional repeat (no push notifications in MVP). |

Integrity: composite foreign keys `(pet_id, household_id)` and `(skill_id, household_id)` make
cross-household references impossible even for a buggy client. `details` is validated per category
by a `CHECK` constraint.

### Why `member_devices` (deviation from the brief, deliberate)

The brief puts the auth user id on the member profile (1:1). On iPhone, an app added to the Home
Screen has **separate storage from Safari**, so the installed app gets a brand-new anonymous user.
A 1:1 mapping would lock Abbie out the moment she installs the app, and any lost phone would mean a
lost identity. So a member has many devices. Linking a device is an explicit, auditable action
(a single-use device-link code, recorded in `invitations` with who created and redeemed it), which
satisfies "identity switching must be explicit and auditable".

## 5. Access and invitations

1. **Setup** — first visitor taps *Set up Ralph's Pack* → `signInAnonymously()` →
   `create_household()` RPC creates household, owner member, device link, Ralph and seed data, then
   **closes setup** (`ralph_private.settings.allow_new_households = false`) so nobody else can create
   a household on the public URL.
2. **Invite** — a member calls `create_invitation('member', 'Abbie')`. Postgres generates a
   16-character Crockford-base32 code (80 bits from `gen_random_bytes`), stores only
   `sha256(code)`, and returns the code once. Shared as `…/join/#CODE` (the hash never reaches a
   server log) or typed manually. Default expiry 72 h.
3. **Redeem** — Abbie opens the link → `preview_invitation()` shows who invited her →
   `signInAnonymously()` → `redeem_invitation()` locks the row (`FOR UPDATE`), checks
   expired / used / revoked, creates her member + device, marks the invite used.
4. **Device link** — same mechanism with `kind = 'device'` and a target member (30-minute default).
   Used for "install on Home Screen", a new phone, or a laptop.
5. **Revocation** — `revoke_invitation()`, `revoke_device()` (cannot remove the last device).

All of this is `SECURITY DEFINER` Postgres functions with `search_path = ''` — server-side, with no
service-role key anywhere in the app.

## 6. Row Level Security

- Helper `ralph_private.my_household_ids()` (security definer, `ralph_private` schema not exposed
  over the API) returns the households of `auth.uid()`'s non-revoked devices.
- Every household table: `select/insert/update/delete … using (household_id in (select ralph_private.my_household_ids()))`.
- `anon` has no table privileges at all. `invitations`, `member_devices`, `household_members`
  are read-only to clients (writes via RPC only; `display_name` is the only updatable member column).
  `invitations.token_hash` is not selectable.
- Storage bucket `ralph-media` is private; object paths start with `<household_id>/`, and
  policies check that first folder against `my_household_ids()`. Images are shown via short-lived
  signed URLs.

## 7. Realtime and reliability

- One Realtime channel per household subscribing to postgres_changes on all household tables
  (INSERT/UPDATE filtered by `household_id`; DELETE delivered by primary key).
- On (re)subscribe, app focus after being hidden, or coming back online, the client re-fetches
  the working set to fill any gap. The database is the source of truth.
- **No lost logs:** every new record gets a client-generated UUID. If the save fails because the
  network is down, it goes to a local outbox (localStorage) and is retried with
  `insert … on conflict do nothing`, so retries can never duplicate. Buttons disable while saving.
- Optimistic UI: the new entry appears immediately and is reconciled when the Realtime echo or
  the insert response arrives.

## 8. PWA

- `public/manifest.webmanifest` (standalone, cream theme, scope `/ralph/`), Apple touch icon and
  meta tags for iOS, maskable icons for Android.
- `public/sw.js`: precaches the app shell + offline page, network-first for navigations,
  cache-first for hashed `/_next/static` assets, never caches Supabase traffic.
- No background sync or push in MVP (not reliable across iOS versions).

## 9. Environment variables

| Name | Where | Value |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `.env.local`, GitHub workflow | `https://tfnlygofikamyoscdrik.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `.env.local`, GitHub workflow | publishable key (public by design; RLS protects data) |
| `NEXT_PUBLIC_BASE_PATH` | optional | `/ralph` (default) |

No secret keys exist in this app.

## 10. Roadmap

| Stage | Scope |
|---|---|
| 0 | Discovery, architecture, schema, invitation design, RLS (this document) |
| 1 | Next.js foundation, design system, navigation, Supabase client, migrations, setup + invite flow |
| 2 | Ralph's profile, Home dashboard, quick actions, feeding/toilet/sleep/activity logging, timeline, attribution |
| 3 | Second member invite, Realtime sync, editing/deleting, access controls, reconnection |
| 4 | Training tracker, skill progress, socialisation, milestones, charts |
| 5 | Photo memories, PWA install, icons, empty/loading states, polish |

Out of scope for MVP (foundations allow later): AI, vet advice, predictions, multi-pet UI,
subscriptions, social, push notifications, native app, medication, offline-first database.
