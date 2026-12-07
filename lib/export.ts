import { APP_NAME, TIMEZONE } from "./config";
import { SKILL_STATUSES, SOCIAL_STATUSES, SUCCESS_LEVELS } from "./domain";
import { summariseSleep, type Night } from "./sleep";
import { dailyStats, type DayStats } from "./stats";
import { addDaysKey, dayKey, diffDaysKey, fmtTime, minutesBetween, todayKey, toInputValue } from "./time";
import type {
  Activity,
  Member,
  MealDetails,
  Memory,
  Pet,
  PlayDetails,
  Reminder,
  SleepDetails,
  Socialisation,
  ToiletDetails,
  TrainingSession,
  TrainingSkill,
  WeightRecord,
} from "./types";

// Data export: everything the household has logged, with the puppy's age on every record, so it
// can be lined up against what's typical for the breed at that age (in a spreadsheet, or by
// handing the JSON to an assistant). Only real records; no baselines are bundled or invented.

type Cell = string | number | boolean | null;
type Table = Record<string, Cell>[];

export type ExportBundle = {
  json: Record<string, unknown>;
  csv: Record<string, Table>;
  summary: { records: number; firstDay: string | null; lastDay: string; ageRange: string | null; petName: string };
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function ageOn(dob: string | null, day: string) {
  if (!dob) return { age_days: null, age_weeks: null };
  const days = diffDaysKey(day, dob);
  return { age_days: days, age_weeks: round1(days / 7) };
}

/** Dublin local "YYYY-MM-DD HH:mm". */
function local(iso: string | null): string | null {
  return iso ? toInputValue(iso).replace("T", " ") : null;
}

function memberName(members: Member[], id: string | null): string | null {
  if (!id) return null;
  return members.find((m) => m.id === id)?.display_name ?? null;
}

function activityRow(a: Activity, dob: string | null, members: Member[], now: Date): Record<string, Cell> {
  const day = dayKey(a.occurred_at);
  const base: Record<string, Cell> = {
    date: day,
    time: fmtTime(a.occurred_at),
    ...ageOn(dob, day),
    category: a.category === "activity" ? "play" : a.category,
    type: null,
    ended_at: local(a.ended_at),
    duration_min: null,
    grams: null,
    food: null,
    appetite: null,
    toilet_location: null,
    toilet_outcome: null,
    consistency: null,
    sleep_location: null,
    crated: null,
    settled: null,
    whining: null,
    setting: null,
    energy: null,
    notes: a.notes,
    logged_by: memberName(members, a.created_by),
    occurred_at_utc: a.occurred_at,
  };
  if (a.category === "meal") {
    const d = a.details as MealDetails;
    Object.assign(base, { type: d.meal_type, grams: d.grams ?? null, food: d.food ?? null, appetite: d.appetite ?? null });
  } else if (a.category === "toilet") {
    const d = a.details as ToiletDetails;
    Object.assign(base, {
      type: d.type,
      toilet_location: d.location,
      toilet_outcome: d.outcome,
      consistency: d.consistency ?? null,
    });
  } else if (a.category === "sleep") {
    const d = a.details as SleepDetails;
    Object.assign(base, {
      type: d.kind,
      duration_min: a.ended_at ? Math.round(minutesBetween(a.occurred_at, a.ended_at)) : null,
      sleep_location: d.location ?? null,
      crated: d.crated ?? null,
      settled: d.settled ?? null,
      whining: d.whining ?? null,
    });
    if (!a.ended_at) base.notes = [a.notes, `Still asleep at export (${Math.round(minutesBetween(a.occurred_at, now))} min so far)`].filter(Boolean).join(" · ");
  } else {
    const d = a.details as PlayDetails;
    Object.assign(base, { type: d.type, duration_min: d.duration_min ?? null, setting: d.setting ?? null, energy: d.energy ?? null });
  }
  return base;
}

function dayRow(d: DayStats, dob: string | null, logged: boolean): Record<string, Cell> {
  return {
    date: d.day,
    ...ageOn(dob, d.day),
    has_logs: logged,
    meals: d.meals,
    food_grams: d.grams,
    wees: d.wees,
    poos: d.poos,
    toilet_entries: d.toiletTotal,
    toilet_successes: d.successes,
    accidents: d.accidents,
    indoor_accidents: d.indoorAccidents,
    toilet_success_rate: d.toiletTotal ? round1((d.successes / d.toiletTotal) * 100) : null,
    // The night that started this evening (see about.caveats), and naps that started this day.
    night_sleep_hours: d.night ? round1(d.night.asleepMinutes / 60) : null,
    night_wake_ups: d.night ? d.night.wakeUps.length : null,
    bedtime: d.night ? fmtTime(d.night.bedtime) : null,
    up_next_morning: d.night?.up ? fmtTime(d.night.up) : null,
    night_in_progress: d.night ? d.night.ongoing : null,
    naps_logged: d.naps,
    nap_hours: round1(d.napMinutes / 60),
    play_minutes: d.playMinutes,
    training_sessions: d.trainingSessions,
    training_minutes: d.trainingMinutes,
  };
}

function nightRow(x: Night, dob: string | null): Record<string, Cell> {
  return {
    night_of: x.night,
    ...ageOn(dob, x.night),
    bedtime: local(x.bedtime),
    up: local(x.up),
    asleep_hours: round1(x.asleepMinutes / 60),
    wake_ups: x.wakeUps.length,
    wake_up_details: x.wakeUps.length
      ? x.wakeUps
          .map((w) => `${fmtTime(w.at)}${w.minutes != null ? ` for ${w.minutes} min` : ""}${w.toilet ? " (toilet)" : ""}`)
          .join("; ")
      : null,
    in_progress: x.ongoing,
  };
}

/**
 * Week-by-week averages over days that have logs, plus the week's latest weight. Grouped by age in
 * weeks when the birthday is known (week n = n…n+1 weeks old), otherwise by calendar week from Monday.
 * Weeks with only a weigh-in still appear, so the growth curve has every point.
 */
function weeklyRows(days: DayStats[], loggedDays: Set<string>, dob: string | null, weights: WeightRecord[]) {
  const weekStart = (day: string) =>
    dob
      ? addDaysKey(dob, Math.floor(diffDaysKey(day, dob) / 7) * 7)
      : addDaysKey(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
  const groups = new Map<string, DayStats[]>();
  for (const d of days) {
    if (!loggedDays.has(d.day)) continue;
    const k = weekStart(d.day);
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const lastWeight = new Map<string, WeightRecord>();
  for (const w of weights) {
    const k = weekStart(w.measured_on);
    const prev = lastWeight.get(k);
    if (!prev || w.measured_on >= prev.measured_on) lastWeight.set(k, w);
  }

  const out: Table = [];
  for (const start of [...new Set([...groups.keys(), ...lastWeight.keys()])].sort()) {
    const list = groups.get(start) ?? [];
    const n = list.length;
    const sum = (f: (d: DayStats) => number) => list.reduce((s, d) => s + f(d), 0);
    const avg = (f: (d: DayStats) => number) => (n ? round1(sum(f) / n) : null);
    const nights = list.flatMap((d) => (d.night && !d.night.ongoing ? [d.night] : []));
    const toilet = sum((d) => d.toiletTotal);
    const weight = lastWeight.get(start);
    out.push({
      ...(dob ? { age_week: diffDaysKey(start, dob) / 7 } : { week_starting: start }),
      from: start,
      to: addDaysKey(start, 6),
      days_logged: n,
      avg_meals_per_day: avg((d) => d.meals),
      avg_food_grams_per_day: avg((d) => d.grams),
      avg_wees_per_day: avg((d) => d.wees),
      avg_poos_per_day: avg((d) => d.poos),
      toilet_success_rate: toilet ? round1((sum((d) => d.successes) / toilet) * 100) : null,
      accidents: n ? sum((d) => d.accidents) : null,
      nights_logged: nights.length,
      avg_night_sleep_hours: nights.length ? round1(nights.reduce((s, x) => s + x.asleepMinutes, 0) / 60 / nights.length) : null,
      avg_night_wake_ups: nights.length ? round1(nights.reduce((s, x) => s + x.wakeUps.length, 0) / nights.length) : null,
      naps_logged: n ? sum((d) => d.naps) : null,
      nap_hours_logged: n ? round1(sum((d) => d.napMinutes) / 60) : null,
      play_minutes: n ? sum((d) => d.playMinutes) : null,
      training_sessions: n ? sum((d) => d.trainingSessions) : null,
      training_minutes: n ? sum((d) => d.trainingMinutes) : null,
      weight_kg: weight ? Number(weight.weight_kg) : null,
      weighed_on: weight?.measured_on ?? null,
    });
  }
  return out;
}

export type ExportData = {
  pets: Pet[];
  members: Member[];
  activities: Activity[];
  skills: TrainingSkill[];
  sessions: TrainingSession[];
  social: Socialisation[];
  weights: WeightRecord[];
  memories: Memory[];
  reminders: Reminder[];
};

/** Turns the household's rows into the export (pure; the Settings card fetches the rows). */
export function assembleExport(data: ExportData, now: Date = new Date()): ExportBundle {
  const { pets, members, activities, skills, sessions, social, weights, memories, reminders } = data;
  const pet = pets[0];
  const dob = pet?.date_of_birth ?? null;
  const today = todayKey(now);
  const skillName = new Map(skills.map((s) => [s.id, s.name]));

  // Days covered: from the first thing logged to today. A night counts for the evening it started.
  const sleep = summariseSleep(activities, now);
  const loggedDays = new Set<string>([
    ...activities.map((a) => dayKey(a.occurred_at)),
    ...sessions.map((s) => dayKey(s.occurred_at)),
    ...sleep.nights.keys(),
  ]);
  const firstDay = [...loggedDays].sort()[0] ?? null;
  const days = firstDay ? dailyStats(firstDay, today, activities, sessions, now) : [];

  const daily = days.map((d) => dayRow(d, dob, loggedDays.has(d.day)));
  const weekly = weeklyRows(days, loggedDays, dob, weights);
  const nightRows = [...sleep.nights.values()].map((x) => nightRow(x, dob));
  const activityRows = activities.map((a) => activityRow(a, dob, members, now));
  const weightRows = weights.map((w) => ({ date: w.measured_on, ...ageOn(dob, w.measured_on), weight_kg: Number(w.weight_kg), notes: w.notes }));
  const trainingRows = sessions.map((s) => {
    const day = dayKey(s.occurred_at);
    return {
      date: day,
      time: fmtTime(s.occurred_at),
      ...ageOn(dob, day),
      skill: skillName.get(s.skill_id) ?? null,
      duration_min: s.duration_min,
      success: s.success,
      success_label: SUCCESS_LEVELS.find((x) => x.value === s.success)?.label ?? null,
      notes: s.notes,
      logged_by: memberName(members, s.created_by),
    };
  });
  const skillRows = skills.map((s) => ({
    skill: s.name,
    status: SKILL_STATUSES.find((x) => x.value === s.status)?.label ?? s.status,
    introduced_on: s.introduced_on,
    age_weeks_when_introduced: s.introduced_on ? ageOn(dob, s.introduced_on).age_weeks : null,
    sessions_logged: sessions.filter((x) => x.skill_id === s.id).length,
    archived: Boolean(s.archived_at),
    description: s.description,
    notes: s.notes,
  }));
  const socialRows = social.map((s) => ({
    experience: s.name,
    status: SOCIAL_STATUSES.find((x) => x.value === s.status)?.label ?? s.status,
    last_exposed_on: s.last_exposed_on,
    age_weeks_at_last_exposure: s.last_exposed_on ? ageOn(dob, s.last_exposed_on).age_weeks : null,
    description: s.description,
    notes: s.notes,
  }));
  const memoryRows = memories.map((m) => ({
    date: m.taken_on,
    ...ageOn(dob, m.taken_on),
    milestone: m.is_milestone,
    milestone_title: m.milestone_title,
    category: m.category,
    caption: m.caption,
    has_photo: Boolean(m.photo_path),
  }));
  const reminderRows = reminders.map((r) => {
    const day = dayKey(r.due_at);
    return {
      title: r.title,
      due: local(r.due_at),
      ...ageOn(dob, day),
      repeat: r.repeat,
      status: r.completed_at ? "done" : new Date(r.due_at) < now ? "overdue" : "upcoming",
      completed_at: local(r.completed_at),
      completed_by: memberName(members, r.completed_by),
      notes: r.notes,
    };
  });

  const ageToday = ageOn(dob, today);
  const firstAge = firstDay ? ageOn(dob, firstDay).age_weeks : null;
  const name = pet?.name ?? "Ralph";
  const breed = pet?.breed ?? null;

  const json = {
    export: {
      app: APP_NAME,
      format_version: 2,
      exported_at: now.toISOString(),
      timezone: TIMEZONE,
      first_day_logged: firstDay,
      last_day: today,
    },
    about: {
      format_notes: "Format 2 counts sleep by night (see caveats). Format 1 split sleep at midnight.",
      purpose: `Everything logged in ${APP_NAME} for ${name}${breed ? ` (${breed})` : ""}, ready to compare with what is typical for the breed at the same age.`,
      how_to_compare:
        "Every record carries age_days and age_weeks (age on that day, from date_of_birth). Line those up with breed and age norms: weight against a growth chart for the breed and sex, daily sleep, meals and food amounts, toilet-training success and accidents, and training and socialisation progress for that age. weekly_summary is the quickest place to start; nights has one row per night with bedtime, wake-ups and time asleep.",
      units: {
        weight: "kg",
        food: "grams",
        durations: "minutes, except fields ending in _hours",
        rates: "percent (0–100)",
        times: `${TIMEZONE} local time, except fields ending in _utc`,
      },
      caveats: [
        "Only what was logged. A day with no entries has has_logs = false and is left out of the weekly averages. A week with only a weigh-in has days_logged = 0 and empty averages.",
        "Sleep is counted by night, never split at midnight. A night runs from his first overnight sleep to his last and belongs to the evening it started; overnight sleeps that start before midday join the previous evening's night. In daily_summary the night_ fields are the night that started that evening.",
        "Night wake-ups are the gaps between that night's sleeps, plus toilet trips logged while he was asleep. A toilet trip logged without ending the sleep has no known length, so asleep_hours includes those few minutes.",
        "Naps count on the day they started. Naps are often not all logged, so nap totals are a minimum; don't add them to night sleep and compare the result with a 24-hour sleep norm unless naps were logged consistently.",
        "A night still in progress at export has night_in_progress / in_progress = true and is left out of the weekly averages.",
        "toilet_success_rate = successes (outside or on a pad) ÷ all toilet entries.",
        "Training success is the 1–4 rating picked when logging: 1 Struggled, 2 Getting there, 3 Good, 4 Nailed it.",
      ],
    },
    pet: pet
      ? {
          name: pet.name,
          breed: pet.breed,
          sex: pet.sex,
          date_of_birth: pet.date_of_birth,
          date_joined_household: pet.date_joined,
          age_today_days: ageToday.age_days,
          age_today_weeks: ageToday.age_weeks,
          food_brand: pet.food_brand,
          food_per_meal_g: pet.food_per_meal_g,
          meals_per_day_target: pet.meals_per_day,
          training_sessions_per_day_target: pet.training_goal_per_day,
          notes: pet.notes,
        }
      : null,
    household_members: members.map((m) => m.display_name),
    weekly_summary: weekly,
    daily_summary: daily,
    nights: nightRows,
    weights: weightRows,
    activities: activityRows,
    training_sessions: trainingRows,
    training_skills: skillRows,
    socialisation: socialRows,
    milestones_and_memories: memoryRows,
    reminders: reminderRows,
  };

  return {
    json,
    csv: {
      weekly: weekly,
      daily: daily,
      nights: nightRows,
      weights: weightRows,
      activities: activityRows,
      training: trainingRows,
      skills: skillRows,
      socialisation: socialRows,
      milestones: memoryRows,
      reminders: reminderRows,
    },
    summary: {
      records: activities.length + sessions.length + weights.length + memories.length + reminders.length,
      firstDay,
      lastDay: today,
      ageRange: firstAge != null && ageToday.age_weeks != null ? weeksRange(Math.floor(firstAge), Math.floor(ageToday.age_weeks)) : null,
      petName: name,
    },
  };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

function csvCell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
  // Stop spreadsheet apps from treating typed text as a formula.
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Table): string {
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [headers.join(","), ...rows.map((r) => headers.map((h) => csvCell(r[h] ?? null)).join(","))];
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function exportFiles(bundle: ExportBundle, format: "json" | "csv"): File[] {
  const stamp = bundle.summary.lastDay;
  const slug = bundle.summary.petName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "ralph";
  if (format === "json") {
    return [
      new File([JSON.stringify(bundle.json, null, 2)], `${slug}-data-${stamp}.json`, { type: "application/json" }),
    ];
  }
  return Object.entries(bundle.csv)
    .filter(([, rows]) => rows.length > 0)
    .map(([name, rows]) => new File([toCsv(rows)], `${slug}-${name}-${stamp}.csv`, { type: "text/csv" }));
}

/** Share sheet on phones (Save to Files, AirDrop, Mail, another app); downloads elsewhere. */
export async function deliverFiles(files: File[], title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  if (typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return "shared";
    } catch (e) {
      if ((e as Error).name === "AbortError") return "cancelled";
      // Fall through to a download if sharing isn't allowed here.
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return "downloaded";
}

/** "11 weeks old", or "9–11 weeks old" when the entries span more than one week of age. */
export function weeksRange(from: number, to: number): string {
  if (from === to) return `${to} ${to === 1 ? "week" : "weeks"} old`;
  return `${from}–${to} weeks old`;
}
