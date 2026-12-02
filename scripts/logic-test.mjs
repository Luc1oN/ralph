// Offline checks for reminder repeats, the Calendar month view and the data export.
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

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("  ✓", name); };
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
ok("daily summary runs from the first log to today; overnight sleep split at midnight", () => {
  const d = b.json.daily_summary;
  assert.deepEqual(d.map((x) => x.date), ["2026-11-30", "2026-12-01", "2026-12-02"]);
  assert.equal(d[0].sleep_hours, 2);
  assert.equal(d[1].sleep_hours, 6);
  assert.equal(d[0].toilet_success_rate, 50);
  assert.equal(d[0].accidents, 1);
  assert.equal(d[1].training_minutes, 5);
  assert.equal(d[2].sleep_hours, 1); // ongoing nap counted up to "now"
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
  assert.deepEqual(c.map((f) => f.name.replace("-2026-12-02.csv", "")), ["ralph-weekly", "ralph-daily", "ralph-weights", "ralph-activities", "ralph-training", "ralph-skills", "ralph-socialisation", "ralph-milestones", "ralph-reminders"]);
  assert.equal(b.summary.ageRange, "10–11 weeks old");
});
ok("an empty household exports cleanly", () => {
  const e = E.assembleExport({ ...data, activities: [], sessions: [], weights: [], memories: [], reminders: [] }, now);
  assert.equal(e.json.daily_summary.length, 0);
  assert.equal(E.exportFiles(e, "csv").length, 2); // skills + socialisation lists still exist
});
console.log(`\n${n} checks passed`);
