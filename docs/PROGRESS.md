# RALPH — Development progress

Resume here. Newest first. Architecture and decisions: [ARCHITECTURE.md](ARCHITECTURE.md).

## Status (2026-11-30)

| Stage | Status |
|---|---|
| 0 · Discovery & architecture | ✅ Done |
| 1 · Foundation (Next.js, design system, nav, Supabase, migrations, setup + invites) | ✅ Built · setup UI verified up to sign-in |
| 2 · Core daily experience (profile, Home, quick actions, logging, timeline, attribution) | ✅ Built · awaiting in-app verification |
| 3 · Shared experience (invites, realtime, edit/delete, access control, reconnection) | ✅ Built · DB access verified · live two-device test pending |
| 4 · Development (training, skills, socialisation, milestones, charts) | ✅ Built · awaiting in-app verification |
| 5 · Memories & polish (photos, PWA, icons, empty/loading states) | ✅ Built · awaiting in-app verification |
| Deploy | ⏳ GitHub repo + Pages not created yet |

### Blocking

- **Anonymous sign-ins are off** in the Supabase project (Authentication → Sign In / Providers →
  Allow anonymous sign-ins). Until they're on, nobody can set up or join, and the in-app screens and
  the realtime test can't be exercised.

### Verified

- All 4 migrations applied to project `tfnlygofikamyoscdrik`.
- `supabase/tests/ralph_security_test.sql`: **51/51 checks pass**, fully rolled back (0 rows left).
- Supabase security advisor: only expected findings for RALPH (its RPCs are intentionally callable).
- `tsc --noEmit` clean; `next build` exports all 8 routes; asset paths correct under `/ralph/`.
- Dev server: Welcome screen and the 3-step setup flow render correctly on a 375 px phone viewport;
  the "anonymous sign-ins disabled" failure shows a clear message and creates nothing.

### Next steps

1. Switch on anonymous sign-ins.
2. Run `npm run test:realtime` (instructions in README → Testing) and the two-origin browser test
   (`localhost` + `127.0.0.1`), then click through every screen on phone and desktop widths.
3. Clean up any test households/users; make sure `allow_new_households` is `true` before Shane's
   real setup.
4. Create the GitHub repo `Luc1oN/ralph`, push, set Pages source to GitHub Actions, verify the live URL.
5. Shane sets up Ralph's Pack on his phone, invites Abbie, both install to Home Screen.

### Known limitations / later

- No push notifications (reminders are in-app only), by design for MVP.
- Updates and deletes need a connection; only *new* entries are queued offline.
- Photos are not queued offline (the form keeps them so nothing is lost; save again when online).
- Free-plan Supabase pauses after 7 days of no activity — daily use prevents this, and PracticePal's
  keep-alive covers the shared project.
- Multi-pet UI, AI features, medication, analytics: out of MVP scope; schema already keys everything by
  `household_id` + `pet_id`.

## Log

### 2026-11-30 — Stages 0–5 built

- Supabase free-plan limit reached → Shane chose to share the PracticePal project; RLS audit of
  PracticePal showed anonymous sign-ins expose nothing new. RALPH uses its own tables, the
  `ralph_private` schema, `ralph_*` RPCs and the `ralph-media` bucket; client session stored under
  `ralph-auth` so it can never collide with PracticePal's.
- Hosting: Shane chose GitHub Pages → static export with `basePath: /ralph`.
- `@supabase/supabase-js` pinned to 2.109.0 (last release supporting Node 20, the local runtime).
- Deliberate deviation: auth user ↔ member is many-to-one via `member_devices` (iPhone Home Screen
  apps don't share Safari's storage). Device linking is explicit, single-use and recorded.
- Chart colours chosen with the dataviz validator (CVD / contrast / chroma all pass).
