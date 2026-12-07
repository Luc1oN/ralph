import { addDaysKey, CLOCK_SLACK_MS, fromInputValue, todayKey } from "./time";
import type { Activity, ReminderAlert } from "./types";

// Ralph's routine: meal times and the weekly weigh-in. The server sends the alerts
// (ralph_private.routine_due in supabase/migrations/20261207000200_ralph_routine_alerts.sql);
// these helpers keep the app's wording and "already fed" rule the same as the server's.

/** Sensible starting times for each number of meals a day. */
export const DEFAULT_MEAL_TIMES: Record<number, string[]> = {
  1: ["08:00"],
  2: ["08:00", "17:00"],
  3: ["07:30", "12:30", "17:30"],
  4: ["07:00", "11:00", "15:00", "19:00"],
};

export const WEEKDAYS = [
  { value: 1, label: "Mon", long: "Monday" },
  { value: 2, label: "Tue", long: "Tuesday" },
  { value: 3, label: "Wed", long: "Wednesday" },
  { value: 4, label: "Thu", long: "Thursday" },
  { value: 5, label: "Fri", long: "Friday" },
  { value: 6, label: "Sat", long: "Saturday" },
  { value: 7, label: "Sun", long: "Sunday" },
] as const;

/** How early a reminder alerts. 0 = at its time. */
export const REMINDER_ALERTS: { value: ReminderAlert; label: string }[] = [
  { value: 0, label: "On time" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

/** "07:30:00" or "07:30" → "07:30". */
export function hhmm(t: string): string {
  return t.slice(0, 5);
}

export function sortedMealTimes(times: readonly string[] | null | undefined): string[] {
  return [...(times ?? [])].map(hhmm).sort();
}

/** Meal names by position (0-based), like ralph_private.meal_name(). */
export function mealSlotName(index: number, count: number): string {
  if (count === 1) return "Meal";
  if (index === 0) return "Breakfast";
  if (index === count - 1) return "Dinner";
  if (index === 1) return "Lunch";
  return "Afternoon meal";
}

/** Meal times for a new count: keep the ones already set if the count hasn't changed. */
export function mealTimesFor(count: number, current: readonly string[] | null | undefined): string[] {
  const now = sortedMealTimes(current);
  return now.length === count ? now : [...(DEFAULT_MEAL_TIMES[count] ?? DEFAULT_MEAL_TIMES[3])];
}

export type MealHint = { name: string; time: string; due: boolean };

const H = 3_600_000;

/**
 * For the Meal button on Home: the meal that's due (its time has passed and nothing has been
 * logged for it), or else the next one. A meal counts as fed if any meal was logged since halfway
 * back to the previous meal time (at most 3 hours before), as in the server's alerts. A missed meal
 * stays "due" until the next meal's window opens.
 */
export function mealHint(
  times: readonly string[] | null | undefined,
  activities: Activity[],
  now: Date = new Date(),
): MealHint | null {
  const sorted = sortedMealTimes(times);
  if (!sorted.length) return null;
  const today = todayKey(now);
  const slots = [-1, 0, 1].flatMap((offset) => {
    const day = addDaysKey(today, offset);
    return sorted.map((t, i) => ({
      name: mealSlotName(i, sorted.length),
      time: t,
      at: new Date(fromInputValue(`${day}T${t}`)).getTime(),
    }));
  });
  const since = slots.map((s, i) => s.at - Math.min(3 * H, (s.at - (i > 0 ? slots[i - 1].at : s.at - 6 * H)) / 2));
  const n = now.getTime();
  const meals = activities
    .filter((a) => a.category === "meal")
    .map((a) => new Date(a.occurred_at).getTime())
    .filter((t) => t <= n + CLOCK_SLACK_MS);
  const fed = (i: number) => meals.some((m) => m >= since[i]);

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.at <= n) {
      const nextOpens = i + 1 < slots.length ? since[i + 1] : Infinity;
      if (!fed(i) && n < nextOpens) return { name: s.name, time: s.time, due: true };
    } else if (!fed(i)) {
      return { name: s.name, time: s.time, due: false };
    }
  }
  return null;
}

/** "Sundays at 10:00". */
export function weighInLabel(day: number | null | undefined, time: string | null | undefined): string | null {
  const d = WEEKDAYS.find((w) => w.value === day);
  return d ? `${d.long}s at ${hhmm(time ?? "10:00")}` : null;
}
