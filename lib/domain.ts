import {
  Bone,
  Camera,
  Droplets,
  Footprints,
  GraduationCap,
  Moon,
  Puzzle,
  Scale,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { dayKey, dayStart, fmtDuration, fmtTime, hourInTz, minutesBetween } from "./time";
import type {
  Activity,
  Appetite,
  Consistency,
  Energy,
  MealDetails,
  MealType,
  Memory,
  MemoryCategory,
  PlayDetails,
  PlayType,
  SkillStatus,
  SleepDetails,
  SleepLocation,
  SocialStatus,
  ToiletDetails,
  ToiletLocation,
  ToiletType,
  TrainingSession,
  TrainingSkill,
  WeightRecord,
  Whining,
} from "./types";

export type LogKind = "meal" | "toilet" | "sleep" | "activity" | "training" | "memory" | "weight";

export type Tone = {
  text: string;
  bg: string;
  solid: string;
  /** CSS colour (a theme variable), for SVG strokes and fills. */
  color: string;
};

export const TONES: Record<LogKind, Tone> = {
  meal: { text: "text-meal", bg: "bg-meal-soft", solid: "bg-meal", color: "var(--meal)" },
  toilet: { text: "text-toilet", bg: "bg-toilet-soft", solid: "bg-toilet", color: "var(--toilet)" },
  sleep: { text: "text-sleep", bg: "bg-sleep-soft", solid: "bg-sleep", color: "var(--sleep)" },
  activity: { text: "text-activity", bg: "bg-activity-soft", solid: "bg-activity", color: "var(--activity)" },
  training: { text: "text-training", bg: "bg-training-soft", solid: "bg-training", color: "var(--training)" },
  memory: { text: "text-memory", bg: "bg-memory-soft", solid: "bg-memory", color: "var(--memory)" },
  weight: { text: "text-weight", bg: "bg-weight-soft", solid: "bg-weight", color: "var(--weight)" },
};

export const KIND_META: Record<LogKind, { label: string; plural: string; icon: LucideIcon }> = {
  meal: { label: "Meal", plural: "Meals", icon: Utensils },
  toilet: { label: "Toilet", plural: "Toilet", icon: Droplets },
  sleep: { label: "Sleep", plural: "Sleep", icon: Moon },
  activity: { label: "Play", plural: "Activity", icon: Bone },
  training: { label: "Training", plural: "Training", icon: GraduationCap },
  memory: { label: "Memory", plural: "Memories", icon: Camera },
  weight: { label: "Weight", plural: "Weight", icon: Scale },
};

export const PLAY_ICONS: Record<PlayType, LucideIcon> = {
  walk: Footprints,
  play: Bone,
  enrichment: Puzzle,
};

// ---------------------------------------------------------------------------
// Option lists (value, label)
// ---------------------------------------------------------------------------
export type Option<T extends string> = { value: T; label: string; hint?: string };

export const MEAL_TYPES: Option<MealType>[] = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "extra", label: "Extra" },
];

export const APPETITES: Option<Appetite>[] = [
  { value: "all", label: "All" },
  { value: "most", label: "Most" },
  { value: "some", label: "Some" },
  { value: "none", label: "Refused" },
];

const APPETITE_SUMMARY: Record<Appetite, string> = {
  all: "Ate it all",
  most: "Ate most",
  some: "Ate some",
  none: "Refused",
};

export const TOILET_TYPES: Option<ToiletType>[] = [
  { value: "wee", label: "Wee" },
  { value: "poo", label: "Poo" },
  { value: "both", label: "Both" },
];

export const TOILET_LOCATIONS: Option<ToiletLocation>[] = [
  { value: "outdoors", label: "Outdoors" },
  { value: "pad", label: "Puppy pad" },
  { value: "indoors", label: "Indoors" },
];

export const CONSISTENCIES: Option<Consistency>[] = [
  { value: "firm", label: "Firm" },
  { value: "normal", label: "Normal" },
  { value: "soft", label: "Soft" },
  { value: "runny", label: "Runny" },
];

export const SLEEP_LOCATIONS: Option<SleepLocation>[] = [
  { value: "crate", label: "Crate" },
  { value: "bed", label: "His bed" },
  { value: "pen", label: "Pen" },
  { value: "sofa", label: "Sofa" },
  { value: "lap", label: "On a lap" },
  { value: "other", label: "Elsewhere" },
];

export const WHINING: Option<Whining>[] = [
  { value: "none", label: "Quiet" },
  { value: "some", label: "A little" },
  { value: "lots", label: "A lot" },
];

export const PLAY_TYPES: Option<PlayType>[] = [
  { value: "walk", label: "Walk" },
  { value: "play", label: "Play" },
  { value: "enrichment", label: "Enrichment" },
];

export const ENERGY: Option<Energy>[] = [
  { value: "low", label: "Calm" },
  { value: "medium", label: "Lively" },
  { value: "high", label: "Zoomies" },
];

export const SUCCESS_LEVELS: { value: 1 | 2 | 3 | 4; label: string }[] = [
  { value: 1, label: "Struggled" },
  { value: 2, label: "Getting there" },
  { value: 3, label: "Good" },
  { value: 4, label: "Nailed it" },
];

export const SKILL_STATUSES: { value: SkillStatus; label: string; step: number }[] = [
  { value: "not_started", label: "Not started", step: 0 },
  { value: "learning", label: "Learning", step: 1 },
  { value: "developing", label: "Developing", step: 2 },
  { value: "consistent", label: "Consistent", step: 3 },
  { value: "mastered", label: "Mastered", step: 4 },
];

export const SOCIAL_STATUSES: { value: SocialStatus; label: string; tone: string }[] = [
  { value: "not_introduced", label: "Not introduced", tone: "bg-muted text-muted-foreground" },
  { value: "introduced", label: "Introduced", tone: "bg-secondary-soft text-primary-strong" },
  { value: "needs_practice", label: "Needs practice", tone: "bg-clay-soft text-clay" },
  { value: "comfortable", label: "Comfortable", tone: "bg-sage-soft text-training" },
];

export const MEMORY_CATEGORIES: Option<MemoryCategory>[] = [
  { value: "everyday", label: "Everyday" },
  { value: "first", label: "A first" },
  { value: "training", label: "Training" },
  { value: "adventure", label: "Adventure" },
  { value: "family", label: "Family" },
  { value: "health", label: "Health" },
  { value: "other", label: "Other" },
];

export const MILESTONE_SUGGESTIONS = [
  "First night home",
  "First vet visit",
  "First walk outside",
  "Slept through the night",
  "A full day with no accidents",
  "First sit on cue",
  "First car journey",
  "First groom",
];

export function labelOf<T extends string>(options: Option<T>[], value: T | undefined | null): string {
  return options.find((o) => o.value === value)?.label ?? "";
}

export function skillStatusLabel(s: SkillStatus) {
  return SKILL_STATUSES.find((x) => x.value === s)?.label ?? s;
}

export function socialStatusMeta(s: SocialStatus) {
  return SOCIAL_STATUSES.find((x) => x.value === s) ?? SOCIAL_STATUSES[0];
}

/** Breakfast before 11, lunch before 15, dinner before 21, otherwise extra. */
export function mealTypeForNow(now = new Date()): MealType {
  const h = hourInTz(now);
  if (h >= 5 && h < 11) return "breakfast";
  if (h >= 11 && h < 15) return "lunch";
  if (h >= 15 && h < 21) return "dinner";
  return "extra";
}

// ---------------------------------------------------------------------------
// Feed entries: one shape for the timeline, whatever table they came from.
// ---------------------------------------------------------------------------
export type FeedEntry = {
  key: string;
  kind: LogKind;
  at: string;
  endAt: string | null;
  title: string;
  subtitle: string;
  timeLabel: string;
  notes: string | null;
  flag: "accident" | "ongoing" | "milestone" | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  source:
    | { table: "activities"; row: Activity }
    | { table: "training_sessions"; row: TrainingSession }
    | { table: "weight_records"; row: WeightRecord }
    | { table: "memories"; row: Memory };
};

const join = (...parts: (string | undefined | null | false)[]) => parts.filter(Boolean).join(" · ");

export function describeActivity(a: Activity, now = new Date()): Pick<FeedEntry, "title" | "subtitle" | "flag" | "timeLabel"> {
  switch (a.category) {
    case "meal": {
      const d = a.details as MealDetails;
      return {
        title: labelOf(MEAL_TYPES, d.meal_type) || "Meal",
        subtitle: join(d.grams != null && `${d.grams} g`, d.food, d.appetite && APPETITE_SUMMARY[d.appetite]),
        flag: null,
        timeLabel: fmtTime(a.occurred_at),
      };
    }
    case "toilet": {
      const d = a.details as ToiletDetails;
      const title = d.type === "both" ? "Wee & poo" : d.type === "wee" ? "Wee" : "Poo";
      return {
        title,
        subtitle: join(
          labelOf(TOILET_LOCATIONS, d.location),
          d.outcome === "accident" ? "Accident" : "Success",
          d.consistency && labelOf(CONSISTENCIES, d.consistency),
        ),
        flag: d.outcome === "accident" ? "accident" : null,
        timeLabel: fmtTime(a.occurred_at),
      };
    }
    case "sleep": {
      const d = a.details as SleepDetails;
      const ongoing = !a.ended_at;
      const mins = minutesBetween(a.occurred_at, a.ended_at ?? now);
      return {
        title: ongoing ? "Sleeping now" : d.kind === "overnight" ? "Overnight sleep" : "Nap",
        subtitle: join(
          fmtDuration(mins),
          d.location && labelOf(SLEEP_LOCATIONS, d.location),
          d.crated === true ? "Door closed" : d.crated === false ? "Free to roam" : null,
          d.settled === true ? "Settled himself" : d.settled === false ? "Needed help settling" : null,
          d.whining && d.whining !== "none" ? `Whined ${labelOf(WHINING, d.whining).toLowerCase()}` : null,
        ),
        flag: ongoing ? "ongoing" : null,
        timeLabel: ongoing ? `Since ${fmtTime(a.occurred_at)}` : `${fmtTime(a.occurred_at)} – ${fmtTime(a.ended_at!)}`,
      };
    }
    case "activity": {
      const d = a.details as PlayDetails;
      return {
        title: labelOf(PLAY_TYPES, d.type) || "Activity",
        subtitle: join(
          d.duration_min != null && fmtDuration(d.duration_min),
          d.setting === "indoor" ? "Indoors" : d.setting === "outdoor" ? "Outdoors" : null,
          d.energy && labelOf(ENERGY, d.energy),
        ),
        flag: null,
        timeLabel: fmtTime(a.occurred_at),
      };
    }
  }
}

export function activityKind(a: Activity): LogKind {
  return a.category;
}

export function feedFromActivity(a: Activity, now = new Date()): FeedEntry {
  return {
    key: `a:${a.id}`,
    kind: a.category,
    at: a.occurred_at,
    endAt: a.ended_at,
    notes: a.notes,
    created_by: a.created_by,
    updated_by: a.updated_by,
    created_at: a.created_at,
    updated_at: a.updated_at,
    source: { table: "activities", row: a },
    ...describeActivity(a, now),
  };
}

export function feedFromSession(s: TrainingSession, skills: Map<string, TrainingSkill>): FeedEntry {
  const skill = skills.get(s.skill_id);
  return {
    key: `t:${s.id}`,
    kind: "training",
    at: s.occurred_at,
    endAt: null,
    title: skill?.name ?? "Training",
    subtitle: join("Training", s.duration_min != null && fmtDuration(s.duration_min), SUCCESS_LEVELS.find((x) => x.value === s.success)?.label),
    timeLabel: fmtTime(s.occurred_at),
    notes: s.notes,
    flag: null,
    created_by: s.created_by,
    updated_by: s.updated_by,
    created_at: s.created_at,
    updated_at: s.updated_at,
    source: { table: "training_sessions", row: s },
  };
}

/**
 * Weigh-ins and memories carry their own date ("Weighed on", the photo's day). Added on that day,
 * they sit at the time they were added; added later, they go on their own day with no time.
 */
function placeOnDay(day: string, createdAt: string): { at: string; timeLabel: string; later: boolean } {
  if (dayKey(createdAt) === day) return { at: createdAt, timeLabel: fmtTime(createdAt), later: false };
  return { at: new Date(dayStart(day).getTime() + 12 * 3_600_000).toISOString(), timeLabel: "", later: true };
}

export function feedFromWeight(w: WeightRecord): FeedEntry {
  const place = placeOnDay(w.measured_on, w.created_at);
  return {
    key: `w:${w.id}`,
    kind: "weight",
    at: place.at,
    endAt: null,
    title: `Weighed ${Number(w.weight_kg).toFixed(2).replace(/\.?0+$/, "")} kg`,
    subtitle: place.later ? "Weight · added later" : "Weight",
    timeLabel: place.timeLabel,
    notes: w.notes,
    flag: null,
    created_by: w.created_by,
    updated_by: w.updated_by,
    created_at: w.created_at,
    updated_at: w.updated_at,
    source: { table: "weight_records", row: w },
  };
}

export function feedFromMemory(m: Memory): FeedEntry {
  const place = placeOnDay(m.taken_on, m.created_at);
  return {
    key: `m:${m.id}`,
    kind: "memory",
    at: place.at,
    endAt: null,
    title: m.is_milestone ? m.milestone_title ?? "Milestone" : m.caption?.split("\n")[0] || "New memory",
    subtitle: m.is_milestone ? "Milestone" : join("Memory", labelOf(MEMORY_CATEGORIES, m.category)),
    timeLabel: place.timeLabel,
    notes: m.is_milestone ? m.caption : null,
    flag: m.is_milestone ? "milestone" : null,
    created_by: m.created_by,
    updated_by: m.updated_by,
    created_at: m.created_at,
    updated_at: m.updated_at,
    source: { table: "memories", row: m },
  };
}

export function weightLabel(kg: number) {
  return `${Number(kg).toFixed(2).replace(/\.?0+$/, "")} kg`;
}
