import { summariseSleep, type Night } from "./sleep";
import { addDaysKey, CLOCK_SLACK_MS, dayEnd, dayKey, dayStart, diffDaysKey, todayKey } from "./time";
import type {
  Activity,
  MealDetails,
  PlayDetails,
  SleepDetails,
  Socialisation,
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
  /** The night that started this evening (see lib/sleep.ts), if any sleep was logged for it. */
  night: Night | null;
  nightMinutes: number;
  nightWakeUps: number;
  /** Naps that started this day. */
  napMinutes: number;
  naps: number;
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
    night: null,
    nightMinutes: 0,
    nightWakeUps: 0,
    napMinutes: 0,
    naps: 0,
    playMinutes: 0,
    trainingSessions: 0,
    trainingMinutes: 0,
  };
}

/** Per-day stats for consecutive days [fromDay … toDay]. Sleep is counted by night (lib/sleep.ts). */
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

  const sleep = summariseSleep(activities, now);
  for (const d of days) {
    const night = sleep.nights.get(d.day) ?? null;
    const nap = sleep.naps.get(d.day);
    d.night = night;
    d.nightMinutes = night ? Math.round(night.asleepMinutes) : 0;
    d.nightWakeUps = night ? night.wakeUps.length : 0;
    d.napMinutes = nap ? Math.round(nap.minutes) : 0;
    d.naps = nap?.count ?? 0;
  }

  for (const a of activities) {
    if (a.category === "sleep") continue;
    const t = new Date(a.occurred_at).getTime();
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
  /** Finished nights in the period (one still in progress isn't averaged). */
  nights: number;
  avgNightMinutes: number | null;
  avgWakeUps: number | null;
  napMinutes: number;
  napDays: number;
  trainingSessions: number;
  trainingMinutes: number;
  playMinutes: number;
};

export function summarise(days: DayStats[]): PeriodSummary {
  const sum = (k: { [K in keyof DayStats]: DayStats[K] extends number ? K : never }[keyof DayStats]) =>
    days.reduce((n, d) => n + d[k], 0);
  const toiletTotal = sum("toiletTotal");
  const successes = sum("successes");
  const nights = days.flatMap((d) => (d.night && !d.night.ongoing ? [d.night] : []));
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
    nights: nights.length,
    avgNightMinutes: nights.length ? nights.reduce((n, x) => n + x.asleepMinutes, 0) / nights.length : null,
    avgWakeUps: nights.length ? nights.reduce((n, x) => n + x.wakeUps.length, 0) / nights.length : null,
    napMinutes: sum("napMinutes"),
    napDays: days.filter((d) => d.naps > 0).length,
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

// ---------------------------------------------------------------------------
// "Due out": his usual gap between toilet trips, from his own last week
// ---------------------------------------------------------------------------

const GAP_WINDOW_DAYS = 7;
/** Shorter gaps are the same trip outside (a wee, then a poo). */
const GAP_MIN = 10;
/** Longer gaps are probably a trip nobody logged. */
const GAP_MAX = 4 * 60;
/** Gaps needed before we trust the pattern. */
const GAP_SAMPLES = 6;

/**
 * His typical time between toilet trips while he's up and about: the median gap over the last
 * week, ignoring gaps that span an overnight sleep. Null until there's enough to go on.
 */
export function usualToiletGap(activities: Activity[], now: Date = new Date()): number | null {
  const nowMs = now.getTime();
  const from = nowMs - GAP_WINDOW_DAYS * 86_400_000;
  const trips = activities
    .filter((a) => a.category === "toilet")
    .map((a) => new Date(a.occurred_at).getTime())
    .filter((t) => t >= from && t <= nowMs)
    .sort((a, b) => a - b);
  const nights = activities
    .filter((a) => a.category === "sleep" && (a.details as SleepDetails).kind === "overnight")
    .map((a) => [new Date(a.occurred_at).getTime(), a.ended_at ? new Date(a.ended_at).getTime() : nowMs] as const);
  const gaps: number[] = [];
  for (let i = 1; i < trips.length; i++) {
    const g = (trips[i] - trips[i - 1]) / 60_000;
    if (g < GAP_MIN || g > GAP_MAX) continue;
    if (nights.some(([s, e]) => trips[i - 1] < e && trips[i] > s)) continue;
    gaps.push(g);
  }
  if (gaps.length < GAP_SAMPLES) return null;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  return Math.max(15, Math.round(median / 5) * 5);
}

export type ToiletHint = { usualMinutes: number; sinceMinutes: number; due: boolean };

/** Is he past his usual gap? Never "due" while he's asleep. */
export function toiletHint(activities: Activity[], now: Date = new Date()): ToiletHint | null {
  const usual = usualToiletGap(activities, now);
  if (usual == null) return null;
  const last = activities
    .filter((a) => a.category === "toilet" && new Date(a.occurred_at).getTime() <= now.getTime() + CLOCK_SLACK_MS)
    .reduce<number | null>((m, a) => Math.max(m ?? 0, new Date(a.occurred_at).getTime()), null);
  if (last == null) return null;
  const since = (now.getTime() - last) / 60_000;
  const asleep = activities.some((a) => a.category === "sleep" && !a.ended_at);
  return { usualMinutes: usual, sinceMinutes: since, due: !asleep && since >= usual };
}

// ---------------------------------------------------------------------------
// Socialisation window
// ---------------------------------------------------------------------------

/** Vets and trainers usually say the window starts closing at 12 weeks and is mostly shut by 16. */
export const SOCIAL_WINDOW_CLOSING_DAYS = 12 * 7;
export const SOCIAL_WINDOW_SHUT_DAYS = 16 * 7;

export type SocialWindow = {
  ageDays: number;
  phase: "open" | "closing";
  /** The day he turns 16 weeks. */
  shutsOn: string;
  daysLeft: number;
  toIntroduce: Socialisation[];
  needsPractice: Socialisation[];
};

/** The Home countdown. Null without a birthday, once he's past 16 weeks, or with nothing left to do. */
export function socialWindow(dob: string | null | undefined, items: Socialisation[], today: string = todayKey()): SocialWindow | null {
  if (!dob) return null;
  const ageDays = diffDaysKey(today, dob);
  if (ageDays < 0 || ageDays > SOCIAL_WINDOW_SHUT_DAYS) return null;
  const sorted = [...items].sort((a, b) => a.sort_order - b.sort_order);
  const toIntroduce = sorted.filter((i) => i.status === "not_introduced");
  const needsPractice = sorted.filter((i) => i.status === "needs_practice");
  if (!toIntroduce.length && !needsPractice.length) return null;
  return {
    ageDays,
    phase: ageDays < SOCIAL_WINDOW_CLOSING_DAYS ? "open" : "closing",
    shutsOn: addDaysKey(dob, SOCIAL_WINDOW_SHUT_DAYS),
    daysLeft: SOCIAL_WINDOW_SHUT_DAYS - ageDays,
    toIntroduce,
    needsPractice,
  };
}

/** Round-number gridlines for the weight chart (0.25, 0.5, 1, 2 or 5 kg apart), with room above and below. */
export function weightScale(kgs: number[]): { domain: [number, number]; ticks: number[] } {
  if (!kgs.length) return { domain: [0, 1], ticks: [0, 1] };
  const lo = Math.min(...kgs);
  const hi = Math.max(...kgs);
  const span = hi - lo;
  const step = span <= 1 ? 0.25 : span <= 2 ? 0.5 : span <= 5 ? 1 : span <= 10 ? 2 : 5;
  const min = Math.max(0, Math.floor((lo - step / 4) / step) * step);
  const max = Math.ceil((hi + step / 4) / step) * step;
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { domain: [min, max], ticks };
}

/** "2", "2.5", "2.25" — the chart's title already says kg. */
export function kgTick(v: number): string {
  return String(Math.round(v * 100) / 100);
}
