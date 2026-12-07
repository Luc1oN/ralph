import { TZDate } from "@date-fns/tz";
import { TIMEZONE } from "./config";

// All "day" logic uses the household timezone (Europe/Dublin), so Shane and Abbie
// always agree on what "today" means. Storage is UTC.

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions, locale = "en-IE") {
  const key = locale + JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: TIMEZONE, ...opts });
    fmtCache.set(key, f);
  }
  return f;
}

function toDate(input: Date | string | number) {
  return input instanceof Date ? input : new Date(input);
}

/** YYYY-MM-DD of an instant in Dublin time. */
export function dayKey(input: Date | string | number = new Date()): string {
  return fmt({ year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(toDate(input));
}

export function todayKey(now: Date = new Date()) {
  return dayKey(now);
}

function parseKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

/** Calendar arithmetic on YYYY-MM-DD keys (timezone-free). */
export function addDaysKey(key: string, n: number): string {
  const { y, m, d } = parseKey(key);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function diffDaysKey(a: string, b: string): number {
  const pa = parseKey(a);
  const pb = parseKey(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86_400_000);
}

/** The instant Dublin's day `key` starts. */
export function dayStart(key: string): Date {
  const { y, m, d } = parseKey(key);
  return new Date(new TZDate(y, m - 1, d, 0, 0, 0, TIMEZONE).getTime());
}

export function dayEnd(key: string): Date {
  return dayStart(addDaysKey(key, 1));
}

export function hourInTz(input: Date | string = new Date()): number {
  return Number(fmt({ hour: "2-digit", hourCycle: "h23" }).format(toDate(input)));
}

export function fmtTime(input: Date | string): string {
  return fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(toDate(input));
}

export function fmtDayLong(key: string): string {
  return fmt({ weekday: "long", day: "numeric", month: "long" }).format(dayStart(key));
}

export function fmtDayShort(key: string): string {
  return fmt({ weekday: "short", day: "numeric", month: "short" }).format(dayStart(key));
}

export function fmtWeekday(key: string): string {
  return fmt({ weekday: "short" }).format(dayStart(key));
}

export function fmtDayMonth(key: string): string {
  return fmt({ day: "numeric", month: "short" }).format(dayStart(key));
}

export function fmtDate(key: string): string {
  return fmt({ day: "numeric", month: "short", year: "numeric" }).format(dayStart(key));
}

export function fmtMonthYear(key: string): string {
  return fmt({ month: "long", year: "numeric" }).format(dayStart(key));
}

export function fmtDateTime(input: Date | string): string {
  const d = toDate(input);
  return `${fmtDayShort(dayKey(d))} · ${fmtTime(d)}`;
}

export function relativeDayLabel(key: string, today = todayKey()): string {
  const diff = diffDaysKey(key, today);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  if (diff === 1) return "Tomorrow";
  return fmtDayShort(key);
}

/** Minutes → "45m", "1h 20m", "9h". */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/**
 * How far ahead of "now" an entry can be and still count as already happened. Screens tick their
 * clock every 30 seconds, so something logged a moment ago can be a few seconds "in the future".
 */
export const CLOCK_SLACK_MS = 2 * 60_000;

/** "just now", "12m ago", "2h 15m ago", "yesterday 18:30", "Mon 18:30". */
export function ago(input: string | Date, now: Date = new Date()): string {
  const d = toDate(input);
  const mins = Math.floor((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 12 * 60) return `${fmtDuration(mins)} ago`;
  const diff = diffDaysKey(dayKey(d), dayKey(now));
  if (diff === 0) return `today ${fmtTime(d)}`;
  if (diff === -1) return `yesterday ${fmtTime(d)}`;
  return `${fmtDayShort(dayKey(d))} ${fmtTime(d)}`;
}

/** Until a future instant: "in 20m", "in 3h", "tomorrow 09:00". */
export function until(input: string | Date, now: Date = new Date()): string {
  const d = toDate(input);
  const mins = Math.round((d.getTime() - now.getTime()) / 60_000);
  if (mins < 0) return `overdue · ${ago(d, now)}`;
  if (mins < 1) return "now";
  if (mins < 60) return `in ${mins}m`;
  const diff = diffDaysKey(dayKey(d), dayKey(now));
  if (diff === 0) return `today ${fmtTime(d)}`;
  if (diff === 1) return `tomorrow ${fmtTime(d)}`;
  return `${fmtDayShort(dayKey(d))} ${fmtTime(d)}`;
}

/** ISO instant → value for <input type="datetime-local"> in Dublin time. */
export function toInputValue(input: string | Date): string {
  const d = toDate(input);
  const parts = fmt(
    { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
    "en-CA",
  ).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** A picked YYYY-MM-DD that's later than `max` becomes `max` (iPhone date pickers ignore max). */
export function clampDay(day: string, max: string): string {
  return day && day > max ? max : day;
}

/** <input type="datetime-local"> value (Dublin time) → ISO instant. */
export function fromInputValue(value: string): string {
  const [date, time = "00:00"] = value.split("T");
  const { y, m, d } = parseKey(date);
  const [hh, mm] = time.split(":").map(Number);
  return new TZDate(y, m - 1, d, hh, mm, 0, TIMEZONE).toISOString();
}

export function greeting(now: Date = new Date()): string {
  const h = hourInTz(now);
  if (h < 5) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/** Puppy-friendly age: weeks while young, then months, then years. */
export function ageText(dob: string | null | undefined, now: Date = new Date()): string | null {
  if (!dob) return null;
  const today = todayKey(now);
  const days = diffDaysKey(today, dob);
  if (days < 0) return "Not born yet";
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"} old`;
  const weeks = Math.floor(days / 7);
  if (weeks < 17) return `${weeks} weeks old`;
  const a = parseKey(today);
  const b = parseKey(dob);
  let months = (a.y - b.y) * 12 + (a.m - b.m);
  if (a.d < b.d) months -= 1;
  if (months < 12) {
    const anchor = new Date(Date.UTC(b.y, b.m - 1 + months, b.d)).toISOString().slice(0, 10);
    const extraWeeks = Math.floor(diffDaysKey(today, anchor) / 7);
    return extraWeeks > 0 ? `${months} months, ${extraWeeks} ${extraWeeks === 1 ? "week" : "weeks"} old` : `${months} months old`;
  }
  const years = Math.floor(months / 12);
  const rem = months % 12;
  const y = `${years} ${years === 1 ? "year" : "years"}`;
  return rem ? `${y}, ${rem} ${rem === 1 ? "month" : "months"} old` : `${y} old`;
}

export function homeForText(joined: string | null | undefined, now: Date = new Date()): string | null {
  if (!joined) return null;
  const days = diffDaysKey(todayKey(now), joined);
  if (days < 0) return `Coming home ${fmtDayShort(joined)}`;
  if (days === 0) return "Home today";
  if (days < 14) return `Home ${days} ${days === 1 ? "day" : "days"}`;
  if (days < 120) return `Home ${Math.floor(days / 7)} weeks`;
  return `Home ${Math.floor(days / 30.44)} months`;
}

export function minutesBetween(a: string | Date, b: string | Date): number {
  return (toDate(b).getTime() - toDate(a).getTime()) / 60_000;
}
