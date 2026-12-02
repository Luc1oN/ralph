"use client";

import { useRef, useState } from "react";
import { Camera, GraduationCap, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { Sheet } from "@/components/ui/sheet";
import { ToggleRow } from "@/components/ui/chips";
import { IconChip } from "@/components/ui/misc";
import { useLogSheet, type LogRequest } from "./log-sheet";
import { KIND_META, MEAL_TYPES, labelOf, mealTypeForNow, type LogKind } from "@/lib/domain";
import { usePet } from "@/lib/hooks";
import { loadPrefs } from "@/lib/prefs";
import { defaultSleepKind } from "@/lib/sleep";
import { deleteRow, getRow, insertRow, updateRow, useRows, type SaveResult } from "@/lib/store";
import { fmtDuration, fmtTime, minutesBetween } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { Activity, MealDetails, SleepDetails, ToiletDetails, ToiletType } from "@/lib/types";

// Home's quick log: the common cases in one tap (or two for toilet). Every quick log shows a
// confirmation with Undo and Details; Details opens the full form for that entry. The in-depth
// forms also live behind the Daily Log "+" button. While he's down for the night, "Night wee"
// logs a wee without waking him up in the app: the night carries on and counts it as a wake-up.

const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as T;

export function QuickLog({ sleeping, now }: { sleeping?: Activity; now: Date }) {
  const pet = usePet();
  const activities = useRows("activities");
  const { open } = useLogSheet();
  const [toiletOpen, setToiletOpen] = useState(false);
  const [accident, setAccident] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const lastTap = useRef<Record<string, number>>({});

  /** Runs a quick log once, ignoring double taps. */
  async function once(key: string, fn: () => Promise<void>) {
    const t = Date.now();
    if (busy || t - (lastTap.current[key] ?? 0) < 1500) return;
    lastTap.current[key] = t;
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  }

  function confirm(res: SaveResult, message: string, details: (id: string) => LogRequest | null, undo?: (id: string) => void) {
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(res.queued ? `${message} — saved on this phone, will sync when you're online` : message, {
      duration: 6000,
      action: {
        label: "Details",
        onClick: () => {
          const req = details(res.id);
          if (req) open(req);
        },
      },
      cancel: undo ? { label: "Undo", onClick: () => undo(res.id) } : undefined,
    });
  }

  const editActivity = (kind: "meal" | "toilet" | "sleep") => (id: string): LogRequest | null => {
    const row = getRow("activities", id);
    return row ? { kind, edit: row } : null;
  };

  async function logMeal() {
    if (!pet) return;
    const at = new Date().toISOString();
    const meal_type = mealTypeForNow();
    const details = clean<MealDetails>({
      meal_type,
      grams: pet.food_per_meal_g ?? undefined,
      food: pet.food_brand ?? undefined,
    });
    const res = await insertRow("activities", { pet_id: pet.id, category: "meal", occurred_at: at, details, notes: null });
    confirm(res, `${labelOf(MEAL_TYPES, meal_type)} logged · ${fmtTime(at)}`, editActivity("meal"), (id) => void deleteRow("activities", id));
  }

  async function logToilet(type: ToiletType, wasAccident: boolean) {
    if (!pet) return;
    const at = new Date().toISOString();
    const details: ToiletDetails = {
      type,
      location: wasAccident ? "indoors" : "outdoors",
      outcome: wasAccident ? "accident" : "success",
    };
    const res = await insertRow("activities", { pet_id: pet.id, category: "toilet", occurred_at: at, details, notes: null });
    const what = type === "wee" ? "Wee" : "Poo";
    confirm(
      res,
      wasAccident ? `${what} accident logged · ${fmtTime(at)}` : `${what} logged · ${fmtTime(at)}`,
      editActivity("toilet"),
      (id) => void deleteRow("activities", id),
    );
  }

  async function nightWee() {
    if (!pet) return;
    const at = new Date().toISOString();
    const details: ToiletDetails = { type: "wee", location: "outdoors", outcome: "success" };
    const res = await insertRow("activities", { pet_id: pet.id, category: "toilet", occurred_at: at, details, notes: null });
    confirm(res, `Night wee logged · ${fmtTime(at)} — still down for the night`, editActivity("toilet"), (id) => void deleteRow("activities", id));
  }

  async function toggleSleep() {
    if (!pet) return;
    const at = new Date().toISOString();
    if (sleeping) {
      const mins = Math.max(0, minutesBetween(sleeping.occurred_at, at));
      const res = await updateRow("activities", sleeping.id, { ended_at: at });
      confirm(res, `Awake — slept ${fmtDuration(mins)}`, editActivity("sleep"), (id) => void updateRow("activities", id, { ended_at: null }));
      return;
    }
    // Remember where he usually sleeps (set the last time someone used the full sleep form).
    const prefs = loadPrefs<SleepDetails>("sleep");
    const details = clean<SleepDetails>({
      kind: defaultSleepKind(activities),
      location: prefs.location,
      crated: prefs.location === "crate" ? prefs.crated : undefined,
    });
    const res = await insertRow("activities", { pet_id: pet.id, category: "sleep", occurred_at: at, ended_at: null, details, notes: null });
    confirm(res, `Sleep started · ${fmtTime(at)} — tap again when he wakes`, editActivity("sleep"), (id) => void deleteRow("activities", id));
  }

  const SleepIcon = sleeping ? Sun : Moon;
  const overnight = sleeping && (sleeping.details as SleepDetails).kind === "overnight";
  const tall: { key: string; kind: LogKind; label: string; caption?: string; icon: typeof Moon; active?: boolean; onClick: () => void }[] = [
    { key: "meal", kind: "meal", label: "Meal", icon: KIND_META.meal.icon, onClick: () => void once("meal", logMeal) },
    { key: "toilet", kind: "toilet", label: "Toilet", icon: KIND_META.toilet.icon, onClick: () => setToiletOpen(true) },
    {
      key: "sleep",
      kind: "sleep",
      label: sleeping ? "Wake up" : "Sleep",
      caption: sleeping ? `Asleep ${fmtDuration(minutesBetween(sleeping.occurred_at, now))}` : undefined,
      icon: SleepIcon,
      active: Boolean(sleeping),
      onClick: () => void once("sleep", toggleSleep),
    },
  ];
  const wide: { key: string; kind: LogKind; label: string; caption: string; icon: typeof Moon; onClick: () => void }[] = [
    { key: "training", kind: "training", label: "Training", caption: "Log a session", icon: GraduationCap, onClick: () => open({ kind: "training" }) },
    { key: "memory", kind: "memory", label: "Memory", caption: "Add a photo", icon: Camera, onClick: () => open({ kind: "memory" }) },
  ];

  return (
    <>
      <div className="grid grid-cols-6 gap-3 md:grid-cols-5">
        {overnight && (
          <button
            type="button"
            onClick={() => void once("nightwee", nightWee)}
            disabled={busy === "nightwee"}
            className="press col-span-6 flex items-center gap-3 rounded-3xl bg-card p-3 text-left shadow-card ring-2 ring-sleep/40 disabled:opacity-60 md:col-span-5"
          >
            <IconChip kind="toilet" icon={KIND_META.toilet.icon} size="lg" />
            <span className="min-w-0 leading-tight">
              <span className="block text-[15px] font-semibold">Night wee</span>
              <span className="block text-[12px] text-muted-foreground">Logs a wee outside and keeps the night going</span>
            </span>
          </button>
        )}
        {tall.map((q) => (
          <button
            key={q.key}
            type="button"
            onClick={q.onClick}
            disabled={busy === q.key}
            className={cn(
              "press col-span-2 flex flex-col items-center gap-2.5 rounded-3xl bg-card px-2 pb-3.5 pt-4 shadow-card disabled:opacity-60 md:col-span-1",
              q.active && "ring-2 ring-sleep/40",
            )}
          >
            <IconChip kind={q.kind} icon={q.icon} size="lg" className={q.active ? "animate-pulse-soft" : undefined} />
            <span className="text-center leading-tight">
              <span className="block text-[13px] font-semibold">{q.label}</span>
              {q.caption && <span className="block text-[11px] text-sleep">{q.caption}</span>}
            </span>
          </button>
        ))}
        {wide.map((q) => (
          <button
            key={q.key}
            type="button"
            onClick={q.onClick}
            className="press col-span-3 flex items-center gap-3 rounded-3xl bg-card p-3 text-left shadow-card md:col-span-1 md:flex-col md:items-center md:gap-2.5 md:px-2 md:pb-3.5 md:pt-4 md:text-center"
          >
            <IconChip kind={q.kind} icon={q.icon} />
            <span className="min-w-0 leading-tight">
              <span className="block text-[13px] font-semibold">{q.label}</span>
              <span className="block text-[11px] text-muted-foreground">{q.caption}</span>
            </span>
          </button>
        ))}
      </div>

      <Sheet
        open={toiletOpen}
        onOpenChange={(o) => {
          setToiletOpen(o);
          if (!o) setAccident(false);
        }}
        title="Toilet"
      >
        <div className="grid grid-cols-2 gap-3">
          {(["wee", "poo"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                const wasAccident = accident;
                setToiletOpen(false);
                setAccident(false);
                void once("toilet", () => logToilet(t, wasAccident));
              }}
              className={cn(
                "press flex h-32 flex-col items-center justify-center gap-3 rounded-3xl shadow-card",
                accident ? "bg-clay-soft text-clay" : "bg-card text-foreground",
              )}
            >
              <IconChip kind="toilet" icon={KIND_META.toilet.icon} size="lg" className={accident ? "bg-white/70 text-clay" : undefined} />
              <span className="font-display text-2xl font-semibold">{t === "wee" ? "Wee" : "Poo"}</span>
            </button>
          ))}
        </div>
        <div className="mt-4">
          <ToggleRow
            label="It was an accident inside"
            description={accident ? "Will be logged as an accident." : "Logged as outside — the usual case."}
            checked={accident}
            onChange={setAccident}
          />
        </div>
        <p className="mt-3 pb-2 text-center text-xs text-muted-foreground">
          Need more detail (puppy pad, consistency, notes)? Tap “Details” on the confirmation.
        </p>
      </Sheet>
    </>
  );
}
