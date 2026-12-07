import { addDaysKey, dayEnd, dayKey, hourInTz } from "./time";
import type { Activity, SleepDetails, SleepKind } from "./types";

// How sleep is counted. Nothing is split at midnight.
//
// - A night is one unit. It runs from his first overnight sleep to his last and belongs to the
//   evening it started ("Tuesday night"). Overnight sleeps that start before midday join the
//   previous evening's night, so going back down at 3:37am stays part of Tuesday night.
// - Wake-ups are the gaps between that night's sleeps, plus toilet trips logged while he was
//   asleep (the one-tap "Night wee"). A one-tap wee doesn't say how long he was up.
// - Naps count on the day they start.

/** Overnight sleeps that start before this hour belong to the previous evening's night. */
export const NIGHT_CUTOFF_HOUR = 12;
/** An "overnight" sleep that ends before midnight, then this long awake, was an evening nap. */
export const EVENING_NAP_GAP_MIN = 60;
/** Toilet trips this close together, or this close to a wake-up, are one trip outside. */
const SAME_OUTING_MIN = 15;
/** Going back to sleep this soon after an overnight sleep ended (before midday) carries the night on. */
const CONTINUE_NIGHT_MIN = 90;

export type WakeUp = {
  /** When he woke: the end of a sleep, or the toilet trip. */
  at: string;
  /** How long he was up, when that's known (it isn't for a one-tap night wee). */
  minutes: number | null;
  /** A toilet trip was logged during it. */
  toilet: boolean;
};

export type Night = {
  /** YYYY-MM-DD of the evening it started. */
  night: string;
  bedtime: string;
  /** When he got up for the morning; null while he's still asleep. */
  up: string | null;
  ongoing: boolean;
  /** Time asleep: the night's sleeps added up (up to now if he's still asleep). */
  asleepMinutes: number;
  wakeUps: WakeUp[];
  sleepIds: string[];
};

export type NapDay = { day: string; minutes: number; count: number };

export type SleepSummary = {
  /** Keyed by the evening each night started. */
  nights: Map<string, Night>;
  /** Keyed by the day each nap started. */
  naps: Map<string, NapDay>;
};

const ms = (iso: string) => new Date(iso).getTime();
const iso = (t: number) => new Date(t).toISOString();
const kindOf = (a: Activity): SleepKind => ((a.details as SleepDetails | null)?.kind === "overnight" ? "overnight" : "nap");

/** The evening a sleep starting at `startIso` counts towards. */
export function nightOf(startIso: string): string {
  const day = dayKey(startIso);
  return hourInTz(startIso) < NIGHT_CUTOFF_HOUR ? addDaysKey(day, -1) : day;
}

export function summariseSleep(activities: Activity[], now: Date = new Date()): SleepSummary {
  const nowMs = now.getTime();
  const end = (a: Activity) => (a.ended_at ? ms(a.ended_at) : Math.max(nowMs, ms(a.occurred_at)));
  const sleeps = activities.filter((a) => a.category === "sleep").sort((a, b) => ms(a.occurred_at) - ms(b.occurred_at));
  const toilets = activities
    .filter((a) => a.category === "toilet")
    .map((a) => ms(a.occurred_at))
    .sort((a, b) => a - b);

  const groups = new Map<string, Activity[]>();
  const napList: Activity[] = [];
  for (const s of sleeps) {
    if (kindOf(s) !== "overnight") {
      napList.push(s);
      continue;
    }
    const k = nightOf(s.occurred_at);
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }

  // An early-evening "overnight" sleep with a long awake spell before bed was really a nap.
  for (const [key, list] of groups) {
    const midnight = dayEnd(key).getTime();
    while (
      list.length > 1 &&
      list[0].ended_at &&
      end(list[0]) <= midnight &&
      (ms(list[1].occurred_at) - end(list[0])) / 60_000 >= EVENING_NAP_GAP_MIN
    ) {
      napList.push(list.shift()!);
    }
  }

  const nights = new Map<string, Night>();
  for (const [key, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const startMs = ms(list[0].occurred_at);
    const last = list[list.length - 1];
    const endMs = end(last);
    const ongoing = !last.ended_at;

    // Gaps between the night's sleeps.
    const gaps: (WakeUp & { from: number; to: number })[] = [];
    for (let i = 1; i < list.length; i++) {
      const from = end(list[i - 1]);
      const to = Math.max(from, ms(list[i].occurred_at));
      gaps.push({ at: iso(from), minutes: Math.round((to - from) / 60_000), toilet: false, from, to });
    }

    // Toilet trips while he was down for the night.
    const inSleep: number[] = [];
    const slack = SAME_OUTING_MIN * 60_000;
    for (const t of toilets) {
      if (t <= startMs || t >= endMs) continue;
      const gap = gaps.find((g) => t >= g.from - slack && t <= g.to + slack);
      if (gap) {
        gap.toilet = true;
        continue;
      }
      // The morning wee, logged just before someone tapped "Wake up".
      if (!ongoing && t >= endMs - slack) continue;
      if (!inSleep.length || t - inSleep[inSleep.length - 1] > slack) inSleep.push(t);
    }

    const wakeUps: WakeUp[] = [
      ...gaps.map(({ at, minutes, toilet }) => ({ at, minutes, toilet })),
      ...inSleep.map((t) => ({ at: iso(t), minutes: null, toilet: true })),
    ].sort((a, b) => ms(a.at) - ms(b.at));

    nights.set(key, {
      night: key,
      bedtime: list[0].occurred_at,
      up: ongoing ? null : last.ended_at,
      ongoing,
      asleepMinutes: list.reduce((n, s) => n + Math.max(0, end(s) - ms(s.occurred_at)) / 60_000, 0),
      wakeUps,
      sleepIds: list.map((s) => s.id),
    });
  }

  const naps = new Map<string, NapDay>();
  for (const s of napList) {
    const day = dayKey(s.occurred_at);
    const v = naps.get(day) ?? { day, minutes: 0, count: 0 };
    v.minutes += Math.max(0, end(s) - ms(s.occurred_at)) / 60_000;
    v.count += 1;
    naps.set(day, v);
  }

  return { nights, naps };
}

/** Evenings and the small hours default to overnight; the rest of the day to a nap. */
export function sleepKindAt(now: Date = new Date()): SleepKind {
  const h = hourInTz(now);
  return h >= 19 || h < 5 ? "overnight" : "nap";
}

/**
 * The kind a new sleep should default to. Going back down soon after waking in the night or early
 * morning (a wee at 5:20, asleep again at 5:30) carries the night on rather than starting a nap.
 */
export function defaultSleepKind(activities: Activity[], now: Date = new Date()): SleepKind {
  if (hourInTz(now) < NIGHT_CUTOFF_HOUR) {
    const nowMs = now.getTime();
    const resumes = activities.some(
      (a) =>
        a.category === "sleep" &&
        kindOf(a) === "overnight" &&
        a.ended_at &&
        ms(a.ended_at) <= nowMs &&
        nowMs - ms(a.ended_at) <= CONTINUE_NIGHT_MIN * 60_000,
    );
    if (resumes) return "overnight";
  }
  return sleepKindAt(now);
}

/** "slept through", "woke once", "woke twice", "woke 3 times". */
export function wakeText(n: number): string {
  if (n === 0) return "slept through";
  if (n === 1) return "woke once";
  if (n === 2) return "woke twice";
  return `woke ${n} times`;
}

/**
 * The night Home shows. Once he's gone down this evening it's tonight ("So far tonight"); until then,
 * and after midnight, it's the night that started yesterday evening ("Last night", or "So far tonight"
 * while he's still asleep in the small hours).
 */
export function homeNight(tonight: Night | null | undefined, lastNight: Night | null | undefined): { night: Night | null; label: string } {
  if (tonight) return { night: tonight, label: "So far tonight" };
  return { night: lastNight ?? null, label: lastNight?.ongoing ? "So far tonight" : "Last night" };
}
