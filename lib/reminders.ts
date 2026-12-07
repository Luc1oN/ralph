import { addDaysKey, dayKey, fromInputValue, toInputValue } from "./time";
import type { Reminder } from "./types";

// Reminder maths shared by Home and the Daily Log's calendar.
// Repeats keep the same Dublin wall-clock time (a 09:00 weekly reminder stays at 09:00 across
// the clock change), and monthly repeats on the 31st land on the last day of shorter months.

function addMonthsKey(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

/** The `n`th repeat of a reminder after `fromIso` (n = 0 is `fromIso` itself). */
export function shiftRepeat(repeat: Reminder["repeat"], fromIso: string, n: number): string {
  if (repeat === "none" || n === 0) return fromIso;
  const [day, time] = toInputValue(fromIso).split("T");
  const key = repeat === "daily" ? addDaysKey(day, n) : repeat === "weekly" ? addDaysKey(day, 7 * n) : addMonthsKey(day, n);
  return fromInputValue(`${key}T${time}`);
}

/** When a repeating reminder is ticked off: its first repeat after now. */
export function nextDue(r: Reminder, now: Date): string {
  for (let n = 1; n < 5000; n++) {
    const at = shiftRepeat(r.repeat, r.due_at, n);
    if (new Date(at) > now) return at;
  }
  return r.due_at;
}

export type ReminderStatus = "done" | "overdue" | "upcoming";

export type Occurrence = {
  key: string;
  reminder: Reminder;
  at: string;
  day: string;
  status: ReminderStatus;
  /** A future repeat of a repeating reminder (not its current due date). */
  projected: boolean;
};

export function reminderStatus(r: Reminder, now: Date): ReminderStatus {
  if (r.completed_at) return "done";
  return new Date(r.due_at) < now ? "overdue" : "upcoming";
}

/** Every time a reminder falls on a Dublin day in [fromDay … toDay], repeats included. */
export function occurrences(reminders: Reminder[], fromDay: string, toDay: string, now: Date): Occurrence[] {
  const out: Occurrence[] = [];
  for (const r of reminders) {
    const repeats = r.repeat !== "none" && !r.completed_at;
    for (let n = 0; n < (repeats ? 1000 : 1); n++) {
      const at = shiftRepeat(r.repeat, r.due_at, n);
      const day = dayKey(at);
      if (day > toDay) break;
      if (day >= fromDay) {
        out.push({
          key: `${r.id}:${n}`,
          reminder: r,
          at,
          day,
          status: n === 0 ? reminderStatus(r, now) : "upcoming",
          projected: n > 0,
        });
      }
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------------------
// Calendar month view
// ---------------------------------------------------------------------------

/** Day keys for a month view ("YYYY-MM"), Monday-first, padded to whole weeks. */
export function monthGrid(month: string): string[] {
  const [y, m] = month.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const start = addDaysKey(`${month}-01`, -lead);
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => addDaysKey(start, i));
}

/** The Monday-to-Sunday week holding `day`. */
export function weekGrid(day: string): string[] {
  const [y, m, d] = day.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDaysKey(day, i - lead));
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Starting time for a reminder added on `day`: 09:00, or the next full hour if today is past 09:00. */
export function defaultDue(day: string, today: string, now: Date): string {
  const nine = fromInputValue(`${day}T09:00`);
  if (day !== today || new Date(nine) > now) return nine;
  return new Date(Math.ceil((now.getTime() + 1) / 3_600_000) * 3_600_000).toISOString();
}
