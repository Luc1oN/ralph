# RALPH — Development progress

Resume here. Newest first. Architecture and decisions: [ARCHITECTURE.md](ARCHITECTURE.md).

## Status (2026-11-30)

| Stage | Status |
|---|---|
| 0 · Discovery & architecture | ✅ Done |
| 1 · Foundation (Next.js, design system, nav, Supabase, migrations, setup + invites) | ✅ Built and verified |
| 2 · Core daily experience (profile, Home, quick actions, logging, timeline, attribution) | ✅ Built and verified |
| 3 · Shared experience (invites, realtime, edit/delete, access control, reconnection) | ✅ Built and verified on two independent sessions |
| 4 · Development (training, skills, socialisation, milestones, charts) | ✅ Built · Training + Insights verified in-app |
| 5 · Memories & polish (photos, PWA, icons, empty/loading states) | ✅ Built · photo upload verified |
| Deploy | ✅ Live at https://luc1on.github.io/ralph/ (Pages via Actions; build + deploy green) |

### Verified (2026-11-30)

- Database: `supabase/tests/ralph_security_test.sql` → **51/51** (RLS isolation, spoof-proof attribution,
  invitation expiry/reuse/revocation, device links + revocation, hidden columns, storage paths, anon access).
- Realtime: `npm run test:realtime` → **12/12** across three independent sessions. New entry reaches the
  other device in ~0.2 s, edits/deletes ~0.5 s; an uninvited session receives nothing and can't read/write.
- In the app, two independent browser sessions (`localhost` = A, `127.0.0.1` = B):
  setup (with photo upload) → invite → join via link → meal on A → toilet accident on B appeared on A's
  Home within 2 s → A edited B's entry, B saw it live with "Logged by B · Edited by A" → B deleted, A
  updated live → Undo restored it on both → sleep start/wake → training session (skill auto-moved to
  Learning) → Daily Log filters → Development → Insights charts → photo memory → storage delete.
- Bugs found and fixed during testing: Realtime "subscribed" fires before the DB stream attaches (now
  re-syncs on the real ready signal); cached photos stayed invisible; the Log "+" button was mispositioned
  by the page fade-in; plus copy/label polish and form-label accessibility.
- `tsc` clean; `next build` exports all routes.
- All test data, photos and guest users removed; `allow_new_households = true`.

### Next steps

1. ~~Deploy~~ — done: repo `Luc1oN/ralph`, live site verified (manifest, icons, service worker, routes).
2. Shane sets up Ralph's Pack **soon after it goes live** (setup stays open until the first household).
3. Invite Abbie; both add to Home Screen and use "Link another device" codes for the installed app.
4. Try it on a real iPhone (install, camera photo upload, offline save + sync).

### Known limitations / later

- Reminder notifications need the Home Screen app on iPhone (Apple's rule) and are switched on per phone in
  Settings. The iOS Simulator can't receive Web Push, so real-device delivery is tested on Shane's iPhone.
  Shane also links reminders to his own calendar with a separate skill that reads the `reminders` table.
- Updates and deletes need a connection; only *new* entries are queued offline.
- Photos are not queued offline (the form keeps them so nothing is lost; save again when online).
- "Undo" after deleting re-creates the entry, so it is re-attributed to whoever pressed Undo.
- Free-plan Supabase pauses after 7 days of no activity — daily use prevents this, and PracticePal's
  keep-alive covers the shared project.
- Multi-pet UI, AI features, medication, analytics: out of MVP scope; schema already keys everything by
  `household_id` + `pet_id`.

## Log

### 2026-12-09 — New app icon: Ralph's face (Shane's icon set)

- Shane's icon set (a drawing of Ralph's face and red harness on brown) replaces the cream "R" tile everywhere:
  `public/icons/` (192, 512, Apple touch 180, favicon 16 and 32), plus `public/favicon.ico`, now linked in
  `app/layout.tsx`. The source art (`ralph-icon.svg`, `icon-1024.png`) is in `docs/icons/`.
  `scripts/make_icons.py`, which drew the old "R", is deleted so it can't overwrite the new icons.
- **Android maskable icons** use the same full-bleed images: even the tightest round crop (the 80% safe circle)
  keeps the whole face and the harness tag.
- **In-app logo:** `Monogram` (welcome/join screens, Settings, and the Home photo placeholder) now shows the
  icon image instead of the "R", so it still matches the Home Screen icon.
- **Service worker cache** bumped to `ralph-v2`. Icons are served cache-first, so without the bump phones
  would have kept showing the old ones.
- **iPhone:** iOS saves a Home Screen app's icon when it's added and never refreshes it. To see the new icon,
  the app has to be removed and added again, which also clears that phone's sign-in.
- **Checked:** on a local build of the site, every icon link and manifest icon returns the right size, only the
  `ralph-v2` cache is in use, and the welcome screen looks right in light and dark. `tsc`, the 48 logic checks
  and `next build` pass. Home and Settings weren't checked on screen (they need a household to sign into).

### 2026-12-07 — Original Home back, toilet "due out" phone alerts (Shane's requests)

- **Home layout back to the original** (as before the "Quicker Home" change): the tall photo, then the
  **Last meal / Last toilet** cards with their details (what he ate, wee/poo and where, "Next · Dinner
  17:30", "Usually every 50m" / "Due out"), then Quick log with its heading. The Quick log buttons are
  plain again (no status line under them). Kept from the last change: the dark-mode colours, the darker
  grey caption text, and the Reminders "Calendar" link now opens the Daily Log (where the calendar lives).
- **Toilet alerts** (`supabase/migrations/20261207000300_ralph_toilet_alerts.sql`). Home showed "Due out"
  but nothing was ever sent to the phones; only meals and the weigh-in had alerts. Now:
  - Settings → Routine → **Toilet breaks** shows his usual gap and has "Alert when he's due out" (off
    until turned on, like the other alerts; per pet, goes to every phone with notifications on).
  - `ralph_private.toilet_due_at()` works out his usual gap with the same rules as `usualToiletGap()`
    (median gap over the past week, 10 min–4 h, not across an overnight sleep, rounded to 5 min, at
    least 15, needs 6 gaps). `toilet_alert()` fires once per trip at last trip + usual gap, sent at most
    30 minutes late; not while he's asleep, and not if he was asleep when it came due (whoever logs the
    wake-up is with him). `routine_due()` adds it when `pets.toilet_alerts` is on.
  - Message: "Ralph's due out · Last out at 21:44. He usually goes every 50m. Tap to log the trip." Tapping
    opens RALPH with the Toilet form (`?log=toilet`).
- **Checked:** the SQL was run on the logic test's toilet fixture (usual 55 min, due 14:13, one alert from
  14:13 to 14:42, none with a nap over 14:13, none once asleep, none with too few trips), matching the
  app. On Ralph's real data it gives a 50-minute gap and would have alerted 3 times on 7 Dec (10:26,
  13:52, 19:32), staying quiet during naps. The every-minute job kept running without errors after the
  migration. `tsc`, 48 logic checks and `next build` pass. Not checked on screen this time (Shane chose
  to publish without the test-household check).

### 2026-12-07 — Quicker Home, night mode, five tabs, darker grey text

- **Home is quicker to use:**
  - The photo is half as tall (2:1), and Quick log sits right under it with no heading.
  - "Last meal" and "Last toilet" are folded into the buttons. Each button shows a status:
    - Meal: "Dinner due" (amber ring) or "2h ago";
    - Toilet: "Due out" or "10m ago";
    - Sleep: "Asleep 1h 20m" or "Awake 40m".
  - Today, Reminders and Recent follow. The socialisation countdown and the install card moved to the bottom.
- **Night mode** (Settings → Appearance, per phone):
  - Auto (follows the iPhone's dark mode) / Light / Dark.
  - "Dark while he's asleep" (on by default): goes dark when his overnight sleep starts and back when he
    wakes. Naps don't count.
  - The choice is applied by a tiny script in `<head>` before the page draws, so there's no white flash.
    The theme colour that tints the status bar follows it too.
  - Dark palette in `app/globals.css` (`[data-theme="dark"]`). Charts use the same colour variables.
  - Code: `lib/theme.ts`, `lib/theme-boot.ts`, `components/appearance-settings.tsx`.
- **Five tabs:** Home, Log, Develop, Insights, Memories. Tab labels went from 11px to 12px.
  - The Calendar is now at the top of the Daily Log. It shows one week, which opens out to the month,
    with reminder marks on each day.
  - Picking a day shows that day's reminders, then its entries. A future day shows just its reminders.
  - "Reminders" (top right) lists everything still to do and done; "+ → Reminder" adds one.
  - `/calendar/` now forwards to the Daily Log, so reminder and routine alerts (which open `calendar/`)
    still land in the right place.
  - Code: `components/day-calendar.tsx`, `components/reminders-sheet.tsx`.
- **Darker grey text:**
  - Captions: `#6f6357` (5.1:1 on the background; was 3.5:1).
  - Faint text: `#8a7d70` (3.5:1; was about 2:1).
  - Night-mode captions are 5.9:1.
- **Bug fixed while testing:** right after tapping Meal or Toilet, the button kept saying "Dinner due" /
  "Due out" for up to 30 seconds. The screen's clock ticks every 30 s, so a brand-new entry looked like it
  was in the future. `mealHint()` and `toiletHint()` now allow 2 minutes of slack (`CLOCK_SLACK_MS`).
- **Verified:**
  - `tsc`, `next build`, and logic tests 48/48. New checks cover night mode, the boot script, Monday-first
    weeks across month ends and clock changes, and the clock slack.
  - On a throwaway household with a day of entries and reminders:
    - every page and sheet at 375px in light and dark, with no sideways scrolling;
    - long month names ("September 2026") fit with every calendar button showing.
  - Night mode end to end: with the phone set to Light, an overnight sleep turned the app dark live, and
    "Wake up" turned it back.
  - iPhone Simulator (Home Screen app, dark appearance): welcome, Home and Daily Log fit, and the status
    bar text stays readable.
  - The test household and its users were removed; sign-ups stay closed.

### 2026-12-07 — Meal times, missed-meal nudges, weekly weigh-in and early reminder alerts

- **What it does:** Settings → Routine has two new screens:
  - **Meal times:** 2–4 meals a day with their times (named Breakfast / Lunch / Afternoon meal / Dinner).
    It replaces "Meals a day" in Ralph's profile. Options:
    - "Alert at meal times": skipped if he's already been fed.
    - "Nudge if a meal isn't logged": 30 minutes after the meal time.
  - **Weekly weigh-in:** a day and time; the alert is skipped if he was weighed in the past week.
  - Meal alerts open the meal form (`?log=meal`), weigh-in alerts the weight form (`?log=weight`).
  - Each reminder now has a **Phone alert** choice: on time, 1 hour before, or 1 day before.
  - Home's Last meal card shows "⏰ Dinner due · 17:30" (amber) when a meal is overdue, or the next meal.
- **Shared, not per phone:** these settings live on the pet, so every phone in the household with
  notifications on gets them. All off by default.
- **"Already fed":**
  - A meal counts as fed if any meal was logged since halfway back to the previous meal time, at most
    3 hours before.
  - The same rule is used in `ralph_private.routine_due()` and in `mealHint()` (`lib/routine.ts`).
  - Alerts go out up to 30 min late (cron hiccups) but never for times before the settings were saved.
- **How:**
  - Migration `20261207000200_ralph_routine_alerts.sql` adds:
    - columns on `pets`: `meal_times`, `meal_alerts`, `meal_missed_alerts`, `weigh_in_*`;
    - `reminders.alert_before_minutes`;
    - `ralph_private.push_routine_sent`, which stops repeats.
  - `push_due()` applies the lead time, `routine_due()` lists routine alerts, and `push_tick()` /
    `ralph_push_claim_due()` handle both kinds.
  - The Edge Function is unchanged. Reminder alerts now say "Due tomorrow at 09:00" when sent a day early.
- **Verified:**
  - DB checks, all rolled back, covering:
    - breakfast, lunch and dinner at their times;
    - missed meal only when nothing was logged;
    - fed early, so no alert;
    - dinner at 23:50 caught after midnight;
    - weigh-in due, or skipped after a recent weigh-in;
    - alerts switched off, and already-sent alerts not repeated;
    - reminder lead times and alert wording.
  - Logic tests 45/45 (meal names and times, Home hint incl. clock change, weigh-in label).
  - End to end on a throwaway household against Mozilla's push service, sent by the cron job:
    - "Lunch not logged yet", with no stale alert for earlier times;
    - "Dinner time for Ralph";
    - "Vet check-up · Due tomorrow at …" a day early.
  - In the app, the `?log=meal` link opened the meal form, and Home showed "Dinner due" then "Next ·
    Breakfast".
  - iPhone Simulator: Routine card, Meal times sheet with the iOS time wheel, weigh-in day chips, save,
    and the reminder form's Phone alert chips. Time values are now centred where the box asks for it.
  - The test household and its users were removed; sign-ups stay closed.

### 2026-12-07 — Phone reminders (Web Push)

- **What it does:** a phone with notifications turned on (Settings → Notifications) gets an alert when a
  reminder is due, even with RALPH closed. Repeating reminders alert at each time until ticked off. Tapping
  the alert opens the Calendar. Every phone in the household that turned them on gets them.
- **How:** `pg_cron` runs `ralph_private.push_tick()` every minute. It only calls the `ralph-push` Edge
  Function when a reminder is due and a phone is subscribed. The function claims due reminders
  (`push_sent` stops repeats), encrypts each alert (RFC 8291 aes128gcm) and signs it with VAPID (RFC 8292)
  using WebCrypto only. The sender keys are made by the function on first use and stay in
  `ralph_private.push_config`. Dead subscriptions (404/410, or 10 failures) are dropped. Migration
  `20261207000100_ralph_push.sql`; function in `supabase/functions/ralph-push/`.
- **Client:** `lib/push.ts` and `components/push-settings.tsx`. They ask permission straight from the tap
  (iPhone rule), show "install first" in Safari, and give up on push-service steps that never answer
  instead of hanging on "Checking…". The service worker shows the alert and opens the right page.
- **Verified:**
  - Logic tests 40/40, including the RFC 8291 example byte for byte and VAPID sign/verify.
  - DB checks 17/17: daily, weekly and monthly reminders across clock changes and month ends; access
    rights.
  - End to end on a throwaway household, against Mozilla's real push service: a due reminder was sent by
    the cron job, accepted (201) and decrypted to the right payload 1–3 s after its time, on both a plain
    and a key-bound channel. It was not sent twice.
  - The iOS Simulator never answers `pushManager.getSubscription()`, so delivery to Apple is checked on a
    real iPhone.

### 2026-12-07 — Fixes from the iPhone simulator review

- Found by running the app in the iOS Simulator (iPhone 17, Safari) on a throwaway household.
- **Date boxes:** iPhone Safari gave date/time inputs a fixed minimum width, so side-by-side boxes
  (setup, Ralph's profile) overflowed the card. Now drawn plain (`appearance: none`, `min-width: 0`),
  with the text centred via the line height of `::-webkit-date-and-time-value`.
- **Future dates:** iPhone pickers ignore `max`, so a future meal/toilet time is set to now with a note,
  and Date of birth, Came home and socialisation "Introduced on" can't go past today.
- **Back-dated weigh-ins and memories** show on the day they're for (noon, "added later"), not the day
  they were typed. The entry sheet header drops the misleading time.
- **Weight chart:** rounded ticks in tidy steps (0.25 / 0.5 / 1 / 2 / 5 kg), less dead space, title
  "Weight (kg)".
- **Home:** "Last night" vs "So far tonight" is picked by `homeNight` (so far tonight only once he's
  down this evening or still asleep); Last meal/toilet details wrap to two lines instead of cutting off.
- **Smaller fixes:** the install card X no longer overlaps the title; the Daily Log has room under the
  last row so the + button doesn't cover it; the accident switch is clay, not green; socialisation
  shows "Last noted today/yesterday" instead of a weekday; the export says "11 weeks old" instead of
  "11–11 weeks old".
- `npm run test:logic` covers placement, the weight scale, the night label, the export age and date
  clamping (37/37, also with `TZ=America/New_York`). Verified on screen in the simulator; test data,
  guest user and the setup opening removed afterwards.
- **Home hero (no photo yet):** the "Asleep" badge sat on top of the R placeholder; they now stack in
  the top-right corner. The text shading also covered "Add Ralph's photo", so taps on it did nothing;
  it now lets taps through. Checked on the iPhone simulator with the hero markup and the built CSS.

### 2026-12-02 — Sleep counted by night, Night wee, "due out", socialisation countdown (Shane's requests)

- **Why:** sleep totals were misleading. Home and Insights split sleep at midnight, while the Daily Log
  put each sleep under the day it started, so Shane's real Tuesday night (bed 23:00, up for a wee 03:30,
  back down 03:37, up 07:30 = 8h 23m, woke once) showed as 1h on Insights and 4h 30m on the Daily Log.
- **Nights** (`lib/sleep.ts`, used by Home, Daily Log, Insights and the export): a night runs from his
  first overnight sleep to his last and belongs to the evening it started; overnight sleeps starting
  before midday join the previous evening. Wake-ups = gaps between the night's sleeps + toilet trips
  logged while he was asleep (trips within 15 min count once; the morning wee logged just before "Wake
  up" doesn't count). An early-evening "overnight" sleep followed by 60+ min awake counts as a nap. Naps
  count in full on the day they start. Nothing is stored differently; existing entries regroup by
  themselves.
- New sleeps default to overnight when going back down within 90 min of an overnight sleep ending
  (before midday), so a 5:30am re-settle carries the night on.
- **Home:** "Last night 8h 23m · woke once" replaces today's split sleep total ("So far tonight" while
  he's still down). **Night wee** button appears on the quick log during an overnight sleep: one tap
  logs a wee outside (Undo / Details as usual) and the night keeps going.
- **Insights:** "Night sleep" chart (one bar per night, tooltip with bedtime → up and each wake-up),
  table with asleep / woke / bed → up / naps, naps listed as a minimum underneath; headline tile is
  "Night sleep" (finished nights only).
- **Daily Log** summary: "night 8h 23m, woke once · 2h of naps" for that evening's night.
- **Due out** (Home's Last toilet card): his usual gap = median of the last 7 days' gaps between trips,
  ignoring gaps under 10 min (same trip), over 4 h (unlogged) or spanning an overnight sleep; needs 6
  gaps. Card turns amber with "Due out · usually every 1h" once past it; never while he's asleep.
- **Socialisation countdown** (Home, until 16 weeks): days left to 16 weeks, a 0–16 week bar with the
  12–16 week closing stretch shaded, what's still to introduce and what needs practice; links to
  Development → Socialisation (`/development/?tab=social`). Hidden with no birthday, after 16 weeks or
  with nothing left to introduce or practise.
- **Export** format 2: `daily_summary` has `night_sleep_hours`, `night_wake_ups`, `bedtime`,
  `up_next_morning`, `naps_logged`, `nap_hours` (midnight-split `sleep_hours` / `night_hours` removed);
  `weekly_summary` has nights logged, average night sleep and wake-ups, naps logged; new `nights` table
  (JSON + CSV), one row per night with wake-up details. Caveats explain the rules.
- Verified offline: `npm run test:logic` 30/30 under Dublin and New York timezones (includes the real
  Tuesday night, one-tap wees, evening naps, the October clock change, due-out and the window maths);
  `tsc` clean; `next build` exports all routes.
- Verified in the app at phone size on a throwaway household (setup reopened for about a minute with
  Shane's OK, then closed; household and its guest user deleted, "Ralph's Pack" untouched) seeded with
  Shane's real Tuesday-night times: Home showed "Last night 8h 23m · woke once", the Last toilet card
  turned amber "Due out · usually every 50m" (and went back to plain while he was asleep), the
  socialisation card showed 34 days left / 6 to introduce and opened the Socialisation tab; Daily Log
  Tuesday read "night 8h 23m, woke once"; Insights tooltip "23:00 → 07:30 · woke once · 03:30 for 7m
  (toilet)"; Night wee logged a wee and the sleep stayed open, counted as a wake-up; export produced
  the new nights CSV. Found and fixed: the night table overflowed a phone screen (now short day labels,
  no wrapping). Not yet tried on an iPhone.

### 2026-12-02 — Reminder fix, Calendar, data export (Shane's requests)

- **Fixed:** new reminders couldn't be saved. The Due picker reused the "When" field from logging, which
  caps times at an hour from now (`max`), and the default due time is tomorrow, so iPhone refused every
  new reminder ("Value must be less than or equal to …"). `WhenField` now takes `future` for reminders.
- **Calendar** (`/calendar/`, new tab): month view (Monday first) with a dot per reminder (coming up /
  done / overdue, with a legend), the selected day's reminders with "Add" prefilled to that day, then
  "Still to do" and "Done" lists. Repeating reminders show their future repeats (dashed icon, can't be
  ticked early). Done reminders stay on the day they were due, so it doubles as appointment history;
  the store now loads every reminder, not just recent ones. Home's Reminders card links to it.
- Repeats now keep Dublin wall-clock time across clock changes, and monthly repeats on the 31st use the
  month's last day (previously browser-local `setMonth`, which could skip into the next month). Ticking a
  done reminder's filled check puts it back on the list.
- **Export** (Settings → Your data): "Prepare export" gathers every row from the server, then "Share for
  analysis" (one JSON with field notes, weekly + daily summaries and every record) or "Share
  spreadsheets" (one CSV per table). Every record carries `age_days` / `age_weeks` from Ralph's date of
  birth so it can be compared with miniature poodle norms; no baselines are bundled. Photo paths aren't
  exported; CSV cells that look like formulas are neutralised. iPhone gets the share sheet (it must come
  straight after a tap, hence two taps); desktops download.
- Calendar marks differ by shape as well as colour (ring = coming up, dot = done, dash = overdue): the
  palette's brown/clay/sage are too close to tell apart by colour alone (dataviz validator ΔE 5.6).
- Weekly export rows cover whole age-weeks, and weeks with only a weigh-in still appear (found in testing).
- Verified: `tsc`, `next build` (calendar route exported), `npm run test:logic` 16/16 under Dublin and
  New York timezones. In the app at phone size on a throwaway household (setup reopened for a few
  minutes with Shane's OK, then closed; household and its guest user deleted afterwards): the exact
  failing reminder (8 Dec 09:30) saved; month view, day agenda, repeats, Still to do / Done, ticking off,
  November history and "Add" prefilled to the chosen day all worked; export gathered all 16 entries and
  produced the JSON + 9 CSVs with correct ages, weekly weights and CSV quoting. Not yet tried on an
  iPhone (share sheet).
- Started then dropped at Shane's request: an "Add to calendar" (.ics / Google) option.

### 2026-11-30 — One-tap quick log (Shane's request)

- Home quick log is now for speed; in-depth logging stays behind the Daily Log "+" and an entry's Edit.
  - **Meal:** one tap logs a meal now (type by time of day, usual grams/food from Ralph's profile).
  - **Toilet:** tap → Wee or Poo (logged as outside/success). An "accident inside" switch in the same
    sheet keeps accidents from being logged as successes.
  - **Sleep:** tap starts a sleep; tap again ("Wake up") ends it and logs the duration. Uses the last
    sleep location chosen in the full form, so crate stats keep working.
  - **Training** and **Memory** still open their full forms. **Play** removed from Home (still in the
    Daily Log "+" menu and filters); Home's Play stat replaced by today's wee · poo counts.
  - Every quick log shows a confirmation with **Undo** and **Details** (opens the full form for that
    entry). Repeat taps within 1.5 s are ignored, so a double tap logs once.
  - "Last meal" / "Last toilet" cards now open that entry's details.
- Verified on a throwaway household (deleted afterwards): DB had exactly 1 meal after a double tap,
  wee success, poo accident, a started-then-ended nap; Undo removed a meal; Details opened the sleep form.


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
