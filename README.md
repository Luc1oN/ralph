# RALPH

_Every little milestone matters._

RALPH is a private, shared puppy-care and development journal for Ralph (a Miniature Poodle) and
his household. Shane and Abbie each log meals, toilet trips, sleep, play and training from their own
phone; entries appear on the other phone instantly; and the small records add up to a picture of
Ralph's development — toilet-training success, crate settling, skills, socialisation, growth and
memories.

- **No passwords.** Each device gets an anonymous Supabase session; joining the household is by a
  single-use invitation code.
- **Installable PWA** for iPhone (Safari → Share → Add to Home Screen), Android and desktop.
- **Live sync** between devices with Supabase Realtime; database-enforced privacy with Row Level Security.

Live: <https://luc1on.github.io/ralph/> (once deployed — see below).

## Technology

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router, static export) · React 19 · TypeScript 5.9 |
| UI | Tailwind CSS 4 · shadcn/ui-style components (Radix, vaul) · Lucide icons · Fraunces + Inter |
| Charts | Recharts |
| Backend | Supabase: Postgres + RLS, anonymous Auth, Realtime, Storage (shares the PracticePal project) |
| Hosting | GitHub Pages via GitHub Actions |

Architecture, data model, invitation design and security: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
Where the build is up to: [docs/PROGRESS.md](docs/PROGRESS.md).

## Install and run locally

This Mac has no system Node; a portable Node 20 lives in `~/.cashflow-deploy-tools`.

```bash
export PATH="$HOME/.cashflow-deploy-tools/node-v20.20.2-darwin-arm64/bin:$PATH"
npm install
npm run dev        # http://localhost:3000/ralph/
```

Other scripts:

| Command | What it does |
|---|---|
| `npm run build` | Static export to `out/` |
| `npm run serve` | Serve `out/` at `http://localhost:4173/ralph/` (like GitHub Pages) |
| `npm run typecheck` | TypeScript check |
| `npm run test:realtime` | Two/three-device realtime + access test (see Testing) |
| `npm run icons` | Regenerate app icons (`python3`, Pillow) |

## Environment

Copy `.env.example` to `.env.local`. All values are public by design (no secrets exist in this app):

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://tfnlygofikamyoscdrik.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the project's publishable key |
| `NEXT_PUBLIC_BASE_PATH` | `/ralph` (use `""` to serve from a domain root) |

## Database setup

Migrations live in `supabase/migrations/` and are applied in filename order (they were applied to
the project with the Supabase MCP integration; the SQL editor works too):

1. `…000100_ralph_core.sql` — tables, constraints, validation, audit triggers
2. `…000200_ralph_rls.sql` — Row Level Security and column privileges
3. `…000300_ralph_functions.sql` — setup, invitations, device links (security-definer RPCs)
4. `…000400_ralph_storage_realtime.sql` — private `ralph-media` bucket + Realtime publication

**One manual dashboard step:** Supabase → PracticePal project → Authentication → Sign In / Providers →
turn on **Allow anonymous sign-ins** → Save. (Not settable from SQL.)

First-time setup is open until the first household is created, then it closes automatically so
nobody else can create one on the public URL. To reopen it (e.g. after deleting everything):
`update ralph_private.settings set allow_new_households = true;`

## Using it

1. Shane opens the app and taps **Set up Ralph's Pack** (name, Ralph's details, optional photo).
2. Settings → **Invite someone** → "Abbie" → **Share link**. Abbie opens it and taps **Join**.
3. **iPhone install:** in Safari tap Share → Add to Home Screen. The installed app has its own storage,
   so open it, tap **I have an invitation code**, and enter the code from Settings → **Link another
   device** (or from the card on Home). Same for a new phone or a laptop.
4. Lost a phone? Anyone in the household can make a device link for that person, and remove the old
   device in Settings → Devices.

## Deployment

Pushing to `main` runs `.github/workflows/deploy.yml`: type-check → `next build` → upload `out/` →
deploy to GitHub Pages. In the repository settings, **Pages → Source must be "GitHub Actions"**.

## Testing

| Test | How |
|---|---|
| Type safety + build | `npm run typecheck && npm run build` |
| Reminder repeats, calendar weeks, night-based sleep, toilet "due out", meal times, night mode, socialisation countdown, data export (48 checks, offline) | `npm run test:logic` |
| Database security (51 checks: RLS isolation between households, attribution can't be spoofed, invitation expiry / reuse / revocation, device links and revocation, hidden columns, storage paths, signed-out access) | Run `supabase/tests/ralph_security_test.sql` as one statement. It rolls everything back; success is the error `RALPH_TESTS_PASSED (51 checks)`. |
| Realtime across devices | Temporarily allow a test household (`update ralph_private.settings set allow_new_households = true;`), run `npm run test:realtime`, then clean up: `delete from public.households where name = 'RALPH realtime test';` and set `allow_new_households` back to `false`. |
| Two independent browsers | Run `npm run dev` and open `http://localhost:3000/ralph/` **and** `http://127.0.0.1:3000/ralph/` — different origins, so they are two separate devices. Set up in one, invite the other, and log in either. |

## Project structure

```
app/              routes: (app)/ home, log, calendar, development, insights, memories, settings · join/
components/       ui/ design system · log/ forms, entry rows, sheets · shell/ navigation, onboarding
lib/              supabase client, live store + outbox, session, time (Europe/Dublin), stats, sleep (nights), reminders, export, media
supabase/         migrations/ and tests/
scripts/          realtime test, static server, icon generator
public/           manifest, service worker, offline page, icons
docs/             ARCHITECTURE.md, PROGRESS.md
```
