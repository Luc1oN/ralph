import { addDaysKey, dayEnd, dayKey, dayStart, todayKey } from "./time";
import type {
  Activity,
  MealDetails,
  PlayDetails,
  SleepDetails,
  ToiletDetails,
  TrainingSession,
} from "./types";

// Everything here is computed from real records only. No placeholders, no estimates.

export type DayStats = {
  day: string;
  meals: number;
  grams: number;
  wees: number;
  poos: number;
  toiletTotal: number;
  successes: number;
  accidents: number;
  indoorAccidents: number;
  napMinutes: number;
  nightMinutes: number;
  sleepMinutes: number;
  playMinutes: number;
  trainingSessions: number;
  trainingMinutes: number;
};

function emptyDay(day: string): DayStats {
  return {
    day,
    meals: 0,
    grams: 0,
    wees: 0,
    poos: 0,
    toiletTotal: 0,
    successes: 0,
    accidents: 0,
    indoorAccidents: 0,
    napMinutes: 0,
    nightMinutes: 0,
    sleepMinutes: 0,
    playMinutes: 0,
    trainingSessions: 0,
    trainingMinutes: 0,
  };
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart)) / 60_000;
}

/** Per-day stats for consecutive days [fromDay … toDay]. Sleep is split across midnight. */
export function dailyStats(
  fromDay: string,
  toDay: string,
  activities: Activity[],
  sessions: TrainingSession[],
  now: Date = new Date(),
): DayStats[] {
  const days: DayStats[] = [];
  for (let d = fromDay; d <= toDay; d = addDaysKey(d, 1)) days.push(emptyDay(d));
  const index = new Map(days.map((d, i) => [d.day, i]));
  const rangeStart = dayStart(fromDay).getTime();
  const rangeEnd = dayEnd(toDay).getTime();
  const nowMs = now.getTime();

  for (const a of activities) {
    const t = new Date(a.occurred_at).getTime();
    if (a.category === "sleep") {
      const end = a.ended_at ? new Date(a.ended_at).getTime() : nowMs;
      if (end <= rangeStart || t >= rangeEnd) continue;
      const kind = (a.details as SleepDetails).kind;
      // Walk the days this sleep touches.
      for (let d = dayKey(Math.max(t, rangeStart)); d <= toDay; d = addDaysKey(d, 1)) {
        const i = index.get(d);
        const ds = dayStart(d).getTime();
        if (ds >= end) break;
        if (i === undefined) continue;
        const mins = overlapMinutes(t, end, ds, dayEnd(d).getTime());
        if (kind === "overnight") days[i].nightMinutes += mins;
        else days[i].napMinutes += mins;
        days[i].sleepMinutes += mins;
      }
      continue;
    }
    if (t < rangeStart || t >= rangeEnd) continue;
    const i = index.get(dayKey(a.occurred_at));
    if (i === undefined) continue;
    const day = days[i];
    if (a.category === "meal") {
      day.meals += 1;
      day.grams += (a.details as MealDetails).grams ?? 0;
    } else if (a.category === "toilet") {
      const d = a.details as ToiletDetails;
      day.toiletTotal += 1;
      if (d.type === "wee" || d.type === "both") day.wees += 1;
      if (d.type === "poo" || d.type === "both") day.poos += 1;
      if (d.outcome === "accident") {
        day.accidents += 1;
        if (d.location === "indoors") day.indoorAccidents += 1;
      } else {
        day.successes += 1;
      }
    } else if (a.category === "activity") {
      day.playMinutes += (a.details as PlayDetails).duration_min ?? 0;
    }
  }

  for (const s of sessions) {
    const t = new Date(s.occurred_at).getTime();
    if (t < rangeStart || t >= rangeEnd) continue;
    const i = index.get(dayKey(s.occurred_at));
    if (i === undefined) continue;
    days[i].trainingSessions += 1;
    days[i].trainingMinutes += s.duration_min ?? 0;
  }

  for (const d of days) {
    d.napMinutes = Math.round(d.napMinutes);
    d.nightMinutes = Math.round(d.nightMinutes);
    d.sleepMinutes = Math.round(d.sleepMinutes);
  }
  return days;
}

export type PeriodSummary = {
  days: number;
  daysWithToilet: number;
  toiletTotal: number;
  successes: number;
  accidents: number;
  indoorAccidents: number;
  successRate: number | null; // 0..1
  meals: number;
  mealsPerDay: number | null;
  avgSleepMinutes: number | null; // over days that have any sleep logged
  trainingSessions: number;
  trainingMinutes: number;
  playMinutes: number;
};

export function summarise(days: DayStats[]): PeriodSummary {
  const sum = (k: keyof DayStats) => days.reduce((n, d) => n + (d[k] as number), 0);
  const toiletTotal = sum("toiletTotal");
  const successes = sum("successes");
  const sleepDays = days.filter((d) => d.sleepMinutes > 0);
  const mealDays = days.filter((d) => d.meals > 0);
  return {
    days: days.length,
    daysWithToilet: days.filter((d) => d.toiletTotal > 0).length,
    toiletTotal,
    successes,
    accidents: sum("accidents"),
    indoorAccidents: sum("indoorAccidents"),
    successRate: toiletTotal ? successes / toiletTotal : null,
    meals: sum("meals"),
    mealsPerDay: mealDays.length ? sum("meals") / mealDays.length : null,
    avgSleepMinutes: sleepDays.length ? sleepDays.reduce((n, d) => n + d.sleepMinutes, 0) / sleepDays.length : null,
    trainingSessions: sum("trainingSessions"),
    trainingMinutes: sum("trainingMinutes"),
    playMinutes: sum("playMinutes"),
  };
}

/** Consecutive days (most recent first) with toilet records and no accidents. */
export function accidentFreeStreak(activities: Activity[], today = todayKey()): number {
  const byDay = new Map<string, { total: number; accidents: number }>();
  for (const a of activities) {
    if (a.category !== "toilet") continue;
    const k = dayKey(a.occurred_at);
    const v = byDay.get(k) ?? { total: 0, accidents: 0 };
    v.total += 1;
    if ((a.details as ToiletDetails).outcome === "accident") v.accidents += 1;
    byDay.set(k, v);
  }
  let streak = 0;
  let d = today;
  const t = byDay.get(today);
  if (t && t.accidents > 0) return 0;
  if (t) streak = 1; // today has records and no accidents so far
  d = addDaysKey(today, -1); // an unlogged today doesn't break the streak
  for (;;) {
    const v = byDay.get(d);
    if (!v || v.accidents > 0) break;
    streak += 1;
    d = addDaysKey(d, -1);
  }
  return streak;
}

export type CrateStats = {
  crateSleeps: number;
  settledKnown: number;
  settled: number;
  whiningKnown: number;
  quiet: number;
  crateMinutes: number;
};

export function crateStats(activities: Activity[], fromIso: string): CrateStats {
  const s: CrateStats = { crateSleeps: 0, settledKnown: 0, settled: 0, whiningKnown: 0, quiet: 0, crateMinutes: 0 };
  for (const a of activities) {
    if (a.category !== "sleep" || a.occurred_at < fromIso) continue;
    const d = a.details as SleepDetails;
    if (d.location !== "crate" && d.crated !== true) continue;
    s.crateSleeps += 1;
    if (a.ended_at) s.crateMinutes += (new Date(a.ended_at).getTime() - new Date(a.occurred_at).getTime()) / 60_000;
    if (d.settled !== undefined) {
      s.settledKnown += 1;
      if (d.settled) s.settled += 1;
    }
    if (d.whining) {
      s.whiningKnown += 1;
      if (d.whining === "none") s.quiet += 1;
    }
  }
  return s;
}

export function lastOfCategory(activities: Activity[], category: Activity["category"]): Activity | undefined {
  // activities are sorted newest first
  return activities.find((a) => a.category === category);
}

export function openSleep(activities: Activity[]): Activity | undefined {
  return activities.find((a) => a.category === "sleep" && !a.ended_at);
}

export function pct(n: number | null | undefined): string {
  if (n == null) return "–";
  return `${Math.round(n * 100)}%`;
}
