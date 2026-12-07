// Offline checks for reminder repeats, the Calendar month view, night-based sleep, the toilet
// "due out" hint, the socialisation countdown, the data export, the fixes from the iPhone review,
// and the Web Push encryption used for reminder notifications (against RFC 8291's worked example).
// Run with `npm run test:logic`. No network or database: everything here is pure functions.
// All times are Europe/Dublin whatever the computer's own timezone is (try TZ=America/New_York).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import assert from "node:assert/strict";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(ROOT + "/package.json");
const { createJiti } = require("jiti");
const jiti = createJiti(ROOT + "/package.json", { alias: { "@/": ROOT + "/" } });
const R = await jiti.import(ROOT + "/lib/reminders.ts");
const T = await jiti.import(ROOT + "/lib/time.ts");
const E = await jiti.import(ROOT + "/lib/export.ts");
const S = await jiti.import(ROOT + "/lib/sleep.ts");
const ST = await jiti.import(ROOT + "/lib/stats.ts");
const D = await jiti.import(ROOT + "/lib/domain.ts");
const W = await jiti.import(ROOT + "/supabase/functions/ralph-push/webpush.ts");
const RT = await jiti.import(ROOT + "/lib/routine.ts");
const TH = await jiti.import(ROOT + "/lib/theme.ts");
const TB = await jiti.import(ROOT + "/lib/theme-boot.ts");

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("  ✓", name); };
const okAsync = async (name, fn) => { await fn(); n++; console.log("  ✓", name); };
const dublin = (iso) => T.toInputValue(iso);
const rem = (o) => ({ id: o.id ?? "r1", household_id: "h", pet_id: "p", title: o.title ?? "Vet", due_at: o.due_at, repeat: o.repeat ?? "none",
  notes: o.notes ?? null, completed_at: o.completed_at ?? null, completed_by: o.completed_by ?? null,
  created_at: "2026-11-01T00:00:00Z", created_by: null, updated_at: "2026-11-01T00:00:00Z", updated_by: null });

console.log("Reminders");
ok("weekly repeat keeps 09:00 across the October clock change", () => {
  const start = T.fromInputValue("2026-10-20T09:00"); // IST
  assert.equal(dublin(R.shiftRepeat("weekly", start, 1)), "2026-10-27T09:00"); // GMT
  assert.equal(dublin(R.shiftRepeat("weekly", start, 2)), "2026-11-03T09:00");
});
ok("monthly repeat on the 31st lands on the last day of shorter months, without drifting", () => {
  const start = T.fromInputValue("2027-01-31T10:00");
  assert.equal(dublin(R.shiftRepeat("monthly", start, 1)), "2027-02-28T10:00");
  assert.equal(dublin(R.shiftRepeat("monthly", start, 2)), "2027-03-31T10:00");
});
ok("daily repeat across the March clock change", () => {
  assert.equal(dublin(R.shiftRepeat("daily", T.fromInputValue("2027-03-27T08:00"), 2)), "2027-03-29T08:00");
});
ok("nextDue skips past repeats to the first one after now", () => {
  const now = new Date(T.fromInputValue("2026-12-05T12:00"));
  const r = rem({ due_at: T.fromInputValue("2026-12-01T09:00"), repeat: "daily" });
  assert.equal(dublin(R.nextDue(r, now)), "2026-12-06T09:00");
});
ok("status: done / overdue / upcoming", () => {
  const now = new Date(T.fromInputValue("2026-12-02T12:00"));
  assert.equal(R.reminderStatus(rem({ due_at: T.fromInputValue("2026-12-01T09:00") }), now), "overdue");
  assert.equal(R.reminderStatus(rem({ due_at: T.fromInputValue("2026-12-08T09:30") }), now), "upcoming");
  assert.equal(R.reminderStatus(rem({ due_at: T.fromInputValue("2026-11-20T09:00"), completed_at: "2026-11-20T10:00:00Z" }), now), "done");
});
ok("occurrences: one-offs in range only; weekly repeats projected; done ones not repeated", () => {
  const now = new Date(T.fromInputValue("2026-12-02T12:00"));
  const list = [
    rem({ id: "vet", due_at: T.fromInputValue("2026-12-08T09:30") }),
    rem({ id: "old", due_at: T.fromInputValue("2026-11-10T09:00"), completed_at: "2026-11-10T09:30:00Z" }),
    rem({ id: "worm", due_at: T.fromInputValue("2026-12-03T18:00"), repeat: "weekly" }),
    rem({ id: "doneweekly", due_at: T.fromInputValue("2026-12-01T18:00"), repeat: "weekly", completed_at: "2026-12-01T19:00:00Z" }),
  ];
  const dec = R.occurrences(list, "2026-11-30", "2027-01-03", now);
  const ids = dec.map((o) => `${o.reminder.id}@${o.day}${o.projected ? "*" : ""}:${o.status}`);
  assert.deepEqual(ids, [
    "doneweekly@2026-12-01:done",
    "worm@2026-12-03:upcoming",
    "vet@2026-12-08:upcoming",
    "worm@2026-12-10*:upcoming",
    "worm@2026-12-17*:upcoming",
    "worm@2026-12-24*:upcoming",
    "worm@2026-12-31*:upcoming",
  ]);
  const nov = R.occurrences(list, "2026-11-01", "2026-11-30", now);
  assert.deepEqual(nov.map((o) => o.reminder.id), ["old"]);
});
ok("a reminder just after midnight Dublin time lands on the right day", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const o = R.occurrences([rem({ due_at: "2026-07-01T23:30:00Z" })], "2026-07-01", "2026-07-02", now); // 00:30 IST on 2 Jul
  assert.equal(o[0].day, "2026-07-02");
});
ok("month grid is Monday-first and whole weeks", () => {
  const g = R.monthGrid("2026-12"); // 1 Dec 2026 is a Tuesday
  assert.equal(g[0], "2026-11-30");
  assert.equal(g.length % 7, 0);
  assert.equal(g.at(-1), "2027-01-03");
  assert.equal(R.monthGrid("2027-02")[0], "2027-02-01"); // Feb 2027 starts on a Monday
  assert.equal(R.shiftMonth("2026-12", 1), "2027-01");
  assert.equal(R.shiftMonth("2027-01", -1), "2026-12");
});
ok("new reminder default time: 09:00, or the next hour today", () => {
  const now = new Date(T.fromInputValue("2026-12-02T14:20"));
  assert.equal(dublin(R.defaultDue("2026-12-08", "2026-12-02", now)), "2026-12-08T09:00");
  assert.equal(dublin(R.defaultDue("2026-12-02", "2026-12-02", now)), "2026-12-02T15:00");
  assert.equal(dublin(R.defaultDue("2026-11-20", "2026-12-02", now)), "2026-11-20T09:00");
});

console.log("Sleep");
const A = (id, category, at, details, end) => ({ id, household_id: "h", pet_id: "p", category, occurred_at: T.fromInputValue(at),
  ended_at: end ? T.fromInputValue(end) : null, details, notes: null,
  created_at: "2026-11-30T00:00:00Z", created_by: "m1", updated_at: "2026-11-30T00:00:00Z", updated_by: "m1" });
const over = (id, from, to) => A(id, "sleep", from, { kind: "overnight" }, to);
const nap = (id, from, to) => A(id, "sleep", from, { kind: "nap" }, to);
const wee = (id, at) => A(id, "toilet", at, { type: "wee", location: "outdoors", outcome: "success" });
const at = (s) => new Date(T.fromInputValue(s));

ok("Tuesday night (woke 3:30 for a wee, back down 3:37) is one night: 8h 23m, woke once", () => {
  const acts = [over("s1", "2026-12-01T23:00", "2026-12-02T03:30"), wee("t1", "2026-12-02T03:32"),
    over("s2", "2026-12-02T03:37", "2026-12-02T07:30"), wee("t2", "2026-12-02T07:34")];
  const { nights } = S.summariseSleep(acts, at("2026-12-02T12:00"));
  assert.deepEqual([...nights.keys()], ["2026-12-01"]);
  const n = nights.get("2026-12-01");
  assert.equal(Math.round(n.asleepMinutes), 503);
  assert.equal(n.wakeUps.length, 1);
  assert.equal(dublin(n.wakeUps[0].at), "2026-12-02T03:30");
  assert.equal(n.wakeUps[0].minutes, 7);
  assert.equal(n.wakeUps[0].toilet, true);
  assert.equal(dublin(n.up), "2026-12-02T07:30");
  assert.equal(S.wakeText(n.wakeUps.length), "woke once");
});
ok("one-tap night wee: the night carries on and it counts once; the morning wee doesn't count", () => {
  const acts = [over("s1", "2026-12-01T22:30", "2026-12-02T07:00"), wee("t1", "2026-12-02T02:10"), wee("t2", "2026-12-02T02:14"), wee("t3", "2026-12-02T06:52")];
  const n = S.summariseSleep(acts, at("2026-12-02T12:00")).nights.get("2026-12-01");
  assert.equal(n.asleepMinutes, 510);
  assert.equal(n.wakeUps.length, 1);
  assert.equal(n.wakeUps[0].minutes, null);
});
ok("a sleep starting before midday belongs to the evening before", () => {
  assert.equal(S.nightOf(T.fromInputValue("2026-12-02T00:40")), "2026-12-01");
  assert.equal(S.nightOf(T.fromInputValue("2026-12-02T11:59")), "2026-12-01");
  assert.equal(S.nightOf(T.fromInputValue("2026-12-02T22:00")), "2026-12-02");
});
ok("an early-evening 'overnight' sleep, then an hour or more awake, counts as a nap", () => {
  const { nights, naps } = S.summariseSleep([over("e", "2026-12-01T19:30", "2026-12-01T21:00"), over("s", "2026-12-01T23:00", "2026-12-02T07:00")], at("2026-12-02T12:00"));
  const n = nights.get("2026-12-01");
  assert.equal(dublin(n.bedtime), "2026-12-01T23:00");
  assert.equal(n.wakeUps.length, 0);
  assert.equal(naps.get("2026-12-01").minutes, 90);
});
ok("a long wake after midnight stays part of the night", () => {
  const n = S.summariseSleep([over("a", "2026-12-01T23:00", "2026-12-02T01:00"), over("b", "2026-12-02T03:00", "2026-12-02T07:00")], at("2026-12-02T12:00")).nights.get("2026-12-01");
  assert.equal(n.wakeUps[0].minutes, 120);
  assert.equal(n.asleepMinutes, 360);
});
ok("a night still going counts up to now and is flagged", () => {
  const n = S.summariseSleep([over("a", "2026-12-01T23:00")], at("2026-12-02T02:00")).nights.get("2026-12-01");
  assert.equal(n.ongoing, true);
  assert.equal(n.up, null);
  assert.equal(n.asleepMinutes, 180);
});
ok("the October clock change: 23:00 to 07:00 is 9 hours", () => {
  const n = S.summariseSleep([over("a", "2026-10-24T23:00", "2026-10-25T07:00")], at("2026-10-25T12:00")).nights.get("2026-10-24");
  assert.equal(n.asleepMinutes, 540);
});
ok("naps count in full on the day they start", () => {
  const { naps } = S.summariseSleep([nap("n1", "2026-12-02T10:50", "2026-12-02T12:51"), nap("n2", "2026-12-02T15:00", "2026-12-02T16:00")], at("2026-12-02T20:00"));
  assert.equal(Math.round(naps.get("2026-12-02").minutes), 181);
  assert.equal(naps.get("2026-12-02").count, 2);
});
ok("default kind: overnight from 19:00, nap in the day, and back down after a 5am wee carries the night on", () => {
  assert.equal(S.defaultSleepKind([], at("2026-12-02T22:00")), "overnight");
  assert.equal(S.defaultSleepKind([], at("2026-12-02T14:00")), "nap");
  const woke = [over("a", "2026-12-01T23:00", "2026-12-02T05:20")];
  assert.equal(S.defaultSleepKind(woke, at("2026-12-02T05:35")), "overnight");
  assert.equal(S.defaultSleepKind(woke, at("2026-12-02T09:30")), "nap");
});
ok("daily stats: the night sits on the evening it started, never split at midnight", () => {
  const acts = [over("s1", "2026-12-01T23:00", "2026-12-02T03:30"), over("s2", "2026-12-02T03:37", "2026-12-02T07:30"), nap("n", "2026-12-02T10:50", "2026-12-02T12:51")];
  const [tue, wed] = ST.dailyStats("2026-12-01", "2026-12-02", acts, [], at("2026-12-02T20:00"));
  assert.equal(tue.nightMinutes, 503);
  assert.equal(tue.nightWakeUps, 1);
  assert.equal(tue.napMinutes, 0);
  assert.equal(wed.night, null);
  assert.equal(wed.napMinutes, 121);
  const sum = ST.summarise([tue, wed]);
  assert.equal(sum.nights, 1);
  assert.equal(Math.round(sum.avgNightMinutes), 503);
  assert.equal(sum.avgWakeUps, 1);
  assert.equal(sum.napDays, 1);
});

console.log("Toilet");
// Day gaps 40, 45, 50, 55, 60, 65 (median 52.5 → 55); 13:18 is the same trip as 13:15.
const dayTrips = ["08:00", "08:40", "09:25", "10:15", "11:10", "12:10", "13:15", "13:18"].map((t, i) => wee(`d${i}`, `2026-12-02T${t}`));
// Night wees 2–2.5h apart while he was down for the night: left out, or the median would be 65.
const nightTrips = [over("night", "2026-12-01T21:00", "2026-12-02T07:30"), ...["00:00", "02:00", "04:10", "06:40"].map((t, i) => wee(`n${i}`, `2026-12-02T${t}`))];
ok("usual gap: median daytime gap; same-trip and overnight gaps left out", () => {
  assert.equal(ST.usualToiletGap([...dayTrips, ...nightTrips], at("2026-12-02T14:00")), 55);
});
ok("due out once past his usual gap, never while asleep, nothing until there's a pattern", () => {
  const all = [...dayTrips, ...nightTrips];
  assert.equal(ST.toiletHint(all, at("2026-12-02T14:15")).due, true); // 57 min since 13:18
  assert.equal(ST.toiletHint(all, at("2026-12-02T13:50")).due, false);
  assert.equal(ST.toiletHint([...all, nap("z", "2026-12-02T13:40")], at("2026-12-02T14:15")).due, false);
  assert.equal(ST.toiletHint(dayTrips.slice(0, 4), at("2026-12-02T14:15")), null);
  // A trip logged a moment ago (a few seconds ahead of the screen's clock) clears "due out".
  const justOut = { ...wee("j", "2026-12-02T14:15"), occurred_at: new Date(at("2026-12-02T14:15").getTime() + 20_000).toISOString() };
  assert.equal(ST.toiletHint([...all, justOut], at("2026-12-02T14:15")).due, false);
});

console.log("Socialisation");
ok("window: days to 16 weeks, what's left to introduce, gone after 16 weeks or with nothing left", () => {
  const item = (name, status, sort_order) => ({ id: name, household_id: "h", pet_id: "p", name, description: null, status, last_exposed_on: null, notes: null, sort_order, is_default: true,
    created_at: "2026-11-30T00:00:00Z", created_by: null, updated_at: "2026-11-30T00:00:00Z", updated_by: null });
  const items = [item("Hoover", "introduced", 1), item("Car", "not_introduced", 3), item("Vet", "not_introduced", 2), item("Kids", "needs_practice", 4)];
  const w = ST.socialWindow("2026-09-15", items, "2026-12-02");
  assert.equal(w.ageDays, 78);
  assert.equal(w.phase, "open");
  assert.equal(w.shutsOn, "2027-01-05");
  assert.equal(w.daysLeft, 34);
  assert.deepEqual(w.toIntroduce.map((i) => i.name), ["Vet", "Car"]);
  assert.equal(w.needsPractice.length, 1);
  assert.equal(ST.socialWindow("2026-09-15", items, "2026-12-10").phase, "closing");
  assert.equal(ST.socialWindow("2026-09-15", items, "2027-01-06"), null);
  assert.equal(ST.socialWindow(null, items, "2026-12-02"), null);
  assert.equal(ST.socialWindow("2026-09-15", [item("Hoover", "comfortable", 1)], "2026-12-02"), null);
});

console.log("Export");
const now = new Date(T.fromInputValue("2026-12-02T20:00"));
const audit = (by = "m1") => ({ created_at: "2026-11-30T00:00:00Z", created_by: by, updated_at: "2026-11-30T00:00:00Z", updated_by: by });
const act = (id, category, at, details, extra = {}) => ({ id, household_id: "h", pet_id: "p", category, occurred_at: T.fromInputValue(at), ended_at: extra.end ? T.fromInputValue(extra.end) : null, details, notes: extra.notes ?? null, ...audit() });
const data = {
  pets: [{ id: "p", household_id: "h", name: "Ralph", breed: "Miniature Poodle", sex: "male", date_of_birth: "2026-09-15", date_joined: "2026-11-20", photo_path: null, food_brand: "Puppy kibble", food_per_meal_g: 40, meals_per_day: 3, training_goal_per_day: 3, notes: null, ...audit() }],
  members: [{ id: "m1", household_id: "h", display_name: "Shane", role: "owner", ...audit() }, { id: "m2", household_id: "h", display_name: "Abbie", role: "member", ...audit() }],
  activities: [
    act("a1", "meal", "2026-11-30T08:00", { meal_type: "breakfast", grams: 40, food: "Puppy kibble", appetite: "all" }),
    act("a2", "toilet", "2026-11-30T08:20", { type: "wee", location: "outdoors", outcome: "success" }),
    act("a3", "toilet", "2026-11-30T12:00", { type: "poo", location: "indoors", outcome: "accident", consistency: "normal" }, { notes: "=SUM(A1) by the door, \"oops\"" }),
    act("a4", "sleep", "2026-11-30T22:00", { kind: "overnight", location: "crate", crated: true }, { end: "2026-12-01T06:00" }),
    act("a5", "activity", "2026-12-01T10:00", { type: "walk", duration_min: 15, setting: "outdoor", energy: "high" }),
    act("a6", "sleep", "2026-12-02T19:00", { kind: "nap" }),
  ],
  skills: [{ id: "s1", household_id: "h", pet_id: "p", name: "Sit", description: null, status: "learning", introduced_on: "2026-11-25", notes: null, sort_order: 1, is_default: true, archived_at: null, ...audit() }],
  sessions: [{ id: "t1", household_id: "h", pet_id: "p", skill_id: "s1", occurred_at: T.fromInputValue("2026-12-01T17:00"), duration_min: 5, success: 3, notes: null, ...audit("m2") }],
  social: [{ id: "x1", household_id: "h", pet_id: "p", name: "Hoover", description: null, status: "introduced", last_exposed_on: "2026-12-01", notes: null, sort_order: 1, is_default: true, ...audit() }],
  weights: [
    { id: "w0", household_id: "h", pet_id: "p", measured_on: "2026-11-21", weight_kg: 1.9, notes: null, ...audit() },
    { id: "w0b", household_id: "h", pet_id: "p", measured_on: "2026-11-22", weight_kg: 1.95, notes: null, ...audit() },
    { id: "w1", household_id: "h", pet_id: "p", measured_on: "2026-11-30", weight_kg: "2.15", notes: null, ...audit() },
  ],
  memories: [{ id: "mem1", household_id: "h", pet_id: "p", photo_path: "h/x.jpg", caption: "First night", taken_on: "2026-11-20", category: "first", is_milestone: true, milestone_title: "Came home", ...audit() }],
  reminders: [rem({ id: "r1", title: "Vet Follow up (Vaccinations)", due_at: T.fromInputValue("2026-12-08T09:30") }), rem({ id: "r2", title: "Worming", due_at: T.fromInputValue("2026-11-28T09:00"), completed_at: "2026-11-28T09:10:00Z", completed_by: "m2" })],
};
const b = E.assembleExport(data, now);
ok("ages are counted from the date of birth", () => {
  assert.equal(b.json.pet.age_today_days, 78);
  assert.equal(b.json.pet.age_today_weeks, 11.1);
  assert.equal(b.json.weights[2].age_days, 76);
  assert.equal(b.json.weights[2].weight_kg, 2.15);
});
ok("daily summary runs from the first log to today; each night sits on the evening it started", () => {
  const d = b.json.daily_summary;
  assert.deepEqual(d.map((x) => x.date), ["2026-11-30", "2026-12-01", "2026-12-02"]);
  assert.equal(d[0].night_sleep_hours, 8);
  assert.equal(d[0].bedtime, "22:00");
  assert.equal(d[0].up_next_morning, "06:00");
  assert.equal(d[0].night_wake_ups, 0);
  assert.equal(d[1].night_sleep_hours, null);
  assert.equal(d[0].toilet_success_rate, 50);
  assert.equal(d[0].accidents, 1);
  assert.equal(d[1].training_minutes, 5);
  assert.equal(d[2].nap_hours, 1); // ongoing nap counted up to "now"
  assert.equal(d[2].naps_logged, 1);
  assert.equal(b.json.export.format_version, 2);
});
ok("nights table: one row per night", () => {
  assert.equal(b.json.nights.length, 1);
  const n = b.json.nights[0];
  assert.equal(n.night_of, "2026-11-30");
  assert.equal(n.bedtime, "2026-11-30 22:00");
  assert.equal(n.up, "2026-12-01 06:00");
  assert.equal(n.asleep_hours, 8);
  assert.equal(n.wake_ups, 0);
  assert.equal(n.in_progress, false);
  assert.equal(n.age_weeks, 10.9);
});
ok("weekly summary groups by age in weeks and averages over logged days", () => {
  const w = b.json.weekly_summary;
  assert.deepEqual(w.map((x) => x.age_week), [9, 10, 11]);
  assert.equal(w[0].days_logged, 0); // only a weigh-in that week
  assert.equal(w[0].weight_kg, 1.95);
  assert.equal(w[0].avg_meals_per_day, null);
  assert.equal(w[1].from, "2026-11-24"); // whole age-week, Tue to Mon for a Tuesday birthday
  assert.equal(w[1].to, "2026-11-30");
  assert.equal(w[1].weight_kg, 2.15);
  assert.equal(w[1].days_logged, 1);
  assert.equal(w[1].nights_logged, 1);
  assert.equal(w[1].avg_night_sleep_hours, 8);
  assert.equal(w[2].days_logged, 2);
});
ok("entries carry who logged them and readable fields", () => {
  const meal = b.json.activities.find((a) => a.category === "meal");
  assert.equal(meal.logged_by, "Shane");
  assert.equal(meal.grams, 40);
  const sleep = b.json.activities.find((a) => a.type === "overnight");
  assert.equal(sleep.duration_min, 480);
  assert.equal(b.json.training_sessions[0].success_label, "Good");
  assert.equal(b.json.training_sessions[0].logged_by, "Abbie");
  assert.equal(b.json.reminders[1].completed_by, "Abbie");
  assert.equal(b.json.reminders[0].status, "upcoming");
  assert.equal(b.json.milestones_and_memories[0].has_photo, true);
  assert.ok(!JSON.stringify(b.json).includes("h/x.jpg"), "photo paths are not exported");
});
ok("CSV quotes commas/quotes and neutralises formulas", () => {
  const csv = E.toCsv(b.csv.activities);
  assert.ok(csv.startsWith("﻿date,time,"));
  assert.ok(csv.includes(`"'=SUM(A1) by the door, ""oops"""`));
  assert.ok(csv.split("\r\n").length >= 7);
});
ok("files: one JSON, one CSV per non-empty table", () => {
  const j = E.exportFiles(b, "json");
  assert.equal(j.length, 1);
  assert.equal(j[0].name, "ralph-data-2026-12-02.json");
  const c = E.exportFiles(b, "csv");
  assert.deepEqual(c.map((f) => f.name.replace("-2026-12-02.csv", "")), ["ralph-weekly", "ralph-daily", "ralph-nights", "ralph-weights", "ralph-activities", "ralph-training", "ralph-skills", "ralph-socialisation", "ralph-milestones", "ralph-reminders"]);
  assert.equal(b.summary.ageRange, "10–11 weeks old");
});
ok("an empty household exports cleanly", () => {
  const e = E.assembleExport({ ...data, activities: [], sessions: [], weights: [], memories: [], reminders: [] }, now);
  assert.equal(e.json.daily_summary.length, 0);
  assert.equal(E.exportFiles(e, "csv").length, 2); // skills + socialisation lists still exist
});
console.log("\nFixes from the simulator review");
const stamp = (created) => ({ created_at: created, created_by: null, updated_at: created, updated_by: null });
ok("a weigh-in typed in today for Saturday sits on Saturday, marked 'added later'", () => {
  const w = { id: "w1", household_id: "h", pet_id: "p", weight_kg: 4.8, measured_on: "2026-12-05", notes: null, ...stamp(T.fromInputValue("2026-12-07T10:15")) };
  const e = D.feedFromWeight(w);
  assert.equal(T.dayKey(e.at), "2026-12-05");
  assert.equal(e.subtitle, "Weight · added later");
  assert.equal(e.timeLabel, "");
});
ok("a weigh-in typed in on the day keeps its real time", () => {
  const created = T.fromInputValue("2026-12-07T10:15");
  const e = D.feedFromWeight({ id: "w2", household_id: "h", pet_id: "p", weight_kg: 4.9, measured_on: "2026-12-07", notes: null, ...stamp(created) });
  assert.equal(e.at, created);
  assert.equal(e.subtitle, "Weight");
  assert.equal(e.timeLabel, T.fmtTime(created));
});
ok("a memory sits on the day it was taken, not the day it was added", () => {
  const m = { id: "m1", household_id: "h", pet_id: "p", photo_path: null, caption: "Beach", taken_on: "2026-11-29", category: "adventure",
    is_milestone: false, milestone_title: null, ...stamp(T.fromInputValue("2026-12-07T00:30")) };
  assert.equal(T.dayKey(D.feedFromMemory(m).at), "2026-11-29");
});
ok("weight axis: even steps that cover every weigh-in with room either side", () => {
  const a = ST.weightScale([3.9, 4.2, 4.8]); // under 1 kg apart: quarter-kilo steps
  assert.deepEqual(a.ticks, [3.75, 4, 4.25, 4.5, 4.75, 5]);
  assert.deepEqual(a.domain, [3.75, 5]);
  const c = ST.weightScale([2.1, 3.4, 4.6]); // 2.5 kg apart: whole kilos
  assert.deepEqual(c.ticks, [1, 2, 3, 4, 5]);
  const b = ST.weightScale([4.8]);
  assert.ok(b.domain[0] < 4.8 && b.domain[1] > 4.8);
  const steps = b.ticks.slice(1).map((t, i) => Math.round((t - b.ticks[i]) * 100) / 100);
  assert.ok(steps.every((x) => x === steps[0]), "steps are even");
  assert.deepEqual(ST.weightScale([]).ticks, [0, 1]);
  assert.equal(ST.kgTick(4.25), "4.25");
  assert.equal(ST.kgTick(4), "4");
});
ok("Home: before bed it's last night; once he's down it's tonight; in the small hours it's 'so far tonight'", () => {
  const last = { night: "2026-12-06", ongoing: false };
  const tonight = { night: "2026-12-07", ongoing: true };
  assert.deepEqual(S.homeNight(null, last), { night: last, label: "Last night" });
  assert.deepEqual(S.homeNight(tonight, last), { night: tonight, label: "So far tonight" });
  assert.equal(S.homeNight(null, { ...last, ongoing: true }).label, "So far tonight");
  assert.deepEqual(S.homeNight(undefined, undefined), { night: null, label: "Last night" });
});
ok("export age range: one week reads '11 weeks old', not '11–11'", () => {
  assert.equal(E.weeksRange(11, 11), "11 weeks old");
  assert.equal(E.weeksRange(1, 1), "1 week old");
  assert.equal(E.weeksRange(10, 11), "10–11 weeks old");
});
ok("dates can't go past the limit; blank stays blank", () => {
  assert.equal(T.clampDay("2026-12-09", "2026-12-07"), "2026-12-07");
  assert.equal(T.clampDay("2026-12-01", "2026-12-07"), "2026-12-01");
  assert.equal(T.clampDay("", "2026-12-07"), "");
});

console.log("\nPhone notifications (Web Push)");
await okAsync("encryption matches the worked example in RFC 8291 byte for byte", async () => {
  const ECDH = { name: "ECDH", namedCurve: "P-256" };
  const asPublic = W.unb64u("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  const jwk = { kty: "EC", crv: "P-256", d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
    x: W.b64u(asPublic.slice(1, 33)), y: W.b64u(asPublic.slice(33, 65)), ext: true };
  const serverKeys = {
    privateKey: await crypto.subtle.importKey("jwk", jwk, ECDH, true, ["deriveBits"]),
    publicKey: await crypto.subtle.importKey("raw", asPublic, ECDH, true, []),
  };
  const body = await W.encryptPayload(
    new TextEncoder().encode("When I grow up, I want to be a watermelon"),
    W.unb64u("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"),
    W.unb64u("BTBZMqHH6r4Tts7J_aSIgg"),
    { serverKeys, salt: W.unb64u("DGv6ra1nlYgDCS1FRnbzlw") },
  );
  assert.equal(body.length, 144);
  assert.equal(W.b64u(body.slice(0, 86)),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
  assert.equal(W.b64u(body.slice(86)),
    "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ");
});
await okAsync("VAPID token is signed by our key, for the push service's origin, and expires within a day", async () => {
  const keys = await W.generateVapidKeys();
  assert.equal(W.unb64u(keys.publicKey).length, 65);
  const auth = await W.vapidAuthorization("https://web.push.apple.com/QGuQyavXutnMZ7j", keys, "https://luc1on.github.io/ralph/");
  const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, keys.publicKey);
  const [h, c, sig] = jwt.split(".");
  const claims = JSON.parse(new TextDecoder().decode(W.unb64u(c)));
  assert.equal(claims.aud, "https://web.push.apple.com");
  assert.equal(claims.sub, "https://luc1on.github.io/ralph/");
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 86400);
  const pub = await crypto.subtle.importKey("raw", W.unb64u(keys.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, W.unb64u(sig), new TextEncoder().encode(`${h}.${c}`)));
});
ok("base64 helpers read padded and url-safe forms alike", () => {
  assert.deepEqual([...W.unb64u("+/8=")], [251, 255]);
  assert.deepEqual([...W.unb64u("-_8")], [251, 255]);
  assert.equal(W.b64u(new Uint8Array([251, 255])), "-_8");
});

console.log("\nRoutine: meal times and weigh-in");
{
  const fed = (id, when) => A(id, "meal", when, { meal_type: "breakfast" });
  const times = ["17:30:00", "07:30:00", "12:30:00"]; // as the database returns them, any order
  ok("meal names follow the order of the day, like the server's", () => {
    assert.deepEqual([0, 1, 2].map((i) => RT.mealSlotName(i, 3)), ["Breakfast", "Lunch", "Dinner"]);
    assert.deepEqual([0, 1].map((i) => RT.mealSlotName(i, 2)), ["Breakfast", "Dinner"]);
    assert.deepEqual([0, 1, 2, 3].map((i) => RT.mealSlotName(i, 4)), ["Breakfast", "Lunch", "Afternoon meal", "Dinner"]);
    assert.deepEqual(RT.sortedMealTimes(times), ["07:30", "12:30", "17:30"]);
  });
  ok("changing meals a day starts from sensible times, keeping saved ones when the count matches", () => {
    assert.deepEqual(RT.mealTimesFor(3, times), ["07:30", "12:30", "17:30"]);
    assert.deepEqual(RT.mealTimesFor(4, times), ["07:00", "11:00", "15:00", "19:00"]);
    assert.deepEqual(RT.mealTimesFor(2, []), ["08:00", "17:00"]);
  });
  ok("Home shows the next meal, or the one that's due if it hasn't been logged", () => {
    assert.equal(RT.mealHint([], [], at("2026-12-02T09:00")), null);
    assert.deepEqual(RT.mealHint(times, [], at("2026-12-02T06:00")), { name: "Breakfast", time: "07:30", due: false });
    assert.deepEqual(RT.mealHint(times, [], at("2026-12-02T07:45")), { name: "Breakfast", time: "07:30", due: true });
    const breakfast = [fed("m1", "2026-12-02T07:40")];
    assert.deepEqual(RT.mealHint(times, breakfast, at("2026-12-02T07:45")), { name: "Lunch", time: "12:30", due: false });
    // Lunch fed early counts; the card moves on to dinner.
    const early = [...breakfast, fed("m2", "2026-12-02T12:05")];
    assert.deepEqual(RT.mealHint(times, early, at("2026-12-02T12:20")), { name: "Dinner", time: "17:30", due: false });
    // A missed lunch stays due until dinner's window opens (15:00), then dinner is next.
    assert.deepEqual(RT.mealHint(times, breakfast, at("2026-12-02T14:30")), { name: "Lunch", time: "12:30", due: true });
    assert.deepEqual(RT.mealHint(times, breakfast, at("2026-12-02T15:10")), { name: "Dinner", time: "17:30", due: false });
    // After dinner, tomorrow's breakfast; a meal logged later than "now" doesn't count.
    const all = [...early, fed("m3", "2026-12-02T17:35")];
    assert.deepEqual(RT.mealHint(times, all, at("2026-12-02T21:00")), { name: "Breakfast", time: "07:30", due: false });
    assert.deepEqual(RT.mealHint(times, [fed("x", "2026-12-02T08:00")], at("2026-12-02T07:45")), { name: "Breakfast", time: "07:30", due: true });
    // …but one logged a moment ago counts, even though the screen's clock is up to 30 seconds behind.
    const justNow = { ...fed("y", "2026-12-02T07:45"), occurred_at: new Date(at("2026-12-02T07:45").getTime() + 20_000).toISOString() };
    assert.deepEqual(RT.mealHint(times, [justNow], at("2026-12-02T07:45")), { name: "Lunch", time: "12:30", due: false });
  });
  ok("meal times keep their Dublin clock time across the clock change", () => {
    // 29 March 2026: clocks go forward at 01:00. Breakfast is still 07:30 local.
    assert.deepEqual(RT.mealHint(times, [], at("2026-03-29T07:31")), { name: "Breakfast", time: "07:30", due: true });
    assert.deepEqual(RT.mealHint(times, [], at("2026-03-29T07:29")), { name: "Breakfast", time: "07:30", due: false });
  });
  ok("weigh-in day reads naturally", () => {
    assert.equal(RT.weighInLabel(7, "10:00:00"), "Sundays at 10:00");
    assert.equal(RT.weighInLabel(1, "08:30"), "Mondays at 08:30");
    assert.equal(RT.weighInLabel(null, "10:00"), null);
  });
}

console.log("\nNight mode and the Daily Log calendar");
{
  ok("night mode follows the phone, a fixed choice, or Ralph's night", () => {
    const auto = { mode: "auto", nightDark: true };
    assert.equal(TH.resolveTheme(auto, false, false), "light");
    assert.equal(TH.resolveTheme(auto, true, false), "dark");
    assert.equal(TH.resolveTheme(auto, false, true), "dark", "dark while he's down for the night");
    assert.equal(TH.resolveTheme({ mode: "light", nightDark: true }, true, false), "light");
    assert.equal(TH.resolveTheme({ mode: "light", nightDark: true }, false, true), "dark");
    assert.equal(TH.resolveTheme({ mode: "light", nightDark: false }, false, true), "light", "night switch off");
    assert.equal(TH.resolveTheme({ mode: "dark", nightDark: false }, false, false), "dark");
  });
  ok("the boot script sets the same theme before the page draws", () => {
    const run = (store, systemDark, now = Date.now()) => {
      let set = null;
      const ls = { getItem: (k) => store[k] ?? null };
      const doc = { documentElement: { setAttribute: (_k, v) => (set = v) } };
      const win = { matchMedia: () => ({ matches: systemDark }) };
      new Function("localStorage", "document", "window", "Date", TB.THEME_BOOT_SCRIPT)(ls, doc, win, { now: () => now });
      return set;
    };
    const night = (msAgo) => ({ [TB.NIGHT_KEY]: String(Date.now() - msAgo) });
    assert.equal(run({}, false), "light");
    assert.equal(run({}, true), "dark");
    assert.equal(run({ [TB.PREFS_KEY]: JSON.stringify({ mode: "light" }) }, true), "light");
    assert.equal(run({ [TB.PREFS_KEY]: JSON.stringify({ mode: "dark" }) }, false), "dark");
    assert.equal(run(night(3 * 3600_000), false), "dark", "Ralph asleep for 3h");
    assert.equal(run(night(20 * 3600_000), false), "light", "a stale night is ignored");
    assert.equal(run({ ...night(3600_000), [TB.PREFS_KEY]: JSON.stringify({ mode: "auto", nightDark: false }) }, false), "light");
  });
  ok("the calendar's week runs Monday to Sunday, across month ends", () => {
    assert.deepEqual(R.weekGrid("2026-12-07"), ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
    assert.deepEqual(R.weekGrid("2026-12-13"), R.weekGrid("2026-12-07"));
    assert.deepEqual(R.weekGrid("2027-01-01"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
    // The week holding the March clock change still has 7 distinct days.
    assert.equal(new Set(R.weekGrid("2026-03-29")).size, 7);
  });
}

console.log(`\n${n} checks passed`);
