"use client";

import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceChips, Stepper, ToggleRow } from "@/components/ui/chips";
import { Field, FormError, Input, Textarea } from "@/components/ui/field";
import { DateField, WhenField } from "./when-field";
import {
  APPETITES,
  CONSISTENCIES,
  ENERGY,
  MEAL_TYPES,
  PLAY_TYPES,
  SLEEP_LOCATIONS,
  SUCCESS_LEVELS,
  TOILET_LOCATIONS,
  TOILET_TYPES,
  WHINING,
  mealTypeForNow,
} from "@/lib/domain";
import { useActiveSkills, usePet } from "@/lib/hooks";
import { loadPrefs, savePrefs } from "@/lib/prefs";
import { REMINDER_ALERTS } from "@/lib/routine";
import { defaultSleepKind } from "@/lib/sleep";
import { deleteRow, insertRow, updateRow, useRows, type SaveResult } from "@/lib/store";
import { fmtDuration, fmtTime, minutesBetween, todayKey } from "@/lib/time";
import type {
  Activity,
  Appetite,
  Consistency,
  Energy,
  MealDetails,
  MealType,
  PlayDetails,
  PlayType,
  Reminder,
  ReminderAlert,
  ReminderRepeat,
  SleepDetails,
  SleepKind,
  SleepLocation,
  ToiletDetails,
  ToiletLocation,
  ToiletType,
  TrainingSession,
  WeightRecord,
  Whining,
} from "@/lib/types";

// ---------------------------------------------------------------------------
// Shared form plumbing
// ---------------------------------------------------------------------------
export type FormProps<T> = { edit?: T; onDone: () => void };

export function FormShell({
  onSubmit,
  saving,
  error,
  submitLabel,
  children,
  extraActions,
}: {
  onSubmit: () => void | Promise<void>;
  saving: boolean;
  error?: string | null;
  submitLabel: string;
  children: ReactNode;
  extraActions?: ReactNode;
}) {
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!saving) void onSubmit();
      }}
      className="flex flex-col"
    >
      {children}
      <FormError>{error}</FormError>
      <div className="sticky bottom-0 -mx-5 mt-1 flex gap-2 bg-gradient-to-t from-background via-background to-background/0 px-5 pb-1 pt-4">
        {extraActions}
        <Button type="submit" size="lg" className="flex-1" loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Save helper: handles duplicate taps, toasts and Undo for new entries. */
export function useSaver(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  async function run(
    action: () => Promise<SaveResult>,
    opts: { message: string; undo?: { table: Parameters<typeof deleteRow>[0] } },
  ) {
    if (busy.current) return; // duplicate submission guard
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const res = await action();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onDone();
      const undo = opts.undo;
      toast.success(res.queued ? `${opts.message} — saved on this phone, will sync when you're online` : opts.message, {
        action: undo
          ? {
              label: "Undo",
              onClick: () => void deleteRow(undo.table, res.id),
            }
          : undefined,
      });
    } catch (e) {
      setError((e as Error).message ?? "Something went wrong.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return { saving, error, setError, run };
}

function NotesField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Notes">
      <Textarea placeholder="Anything worth remembering…" value={value} maxLength={2000} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as T;

// ---------------------------------------------------------------------------
// Meal
// ---------------------------------------------------------------------------
export function MealForm({ edit, onDone }: FormProps<Activity>) {
  const pet = usePet();
  const prev = edit ? (edit.details as MealDetails) : undefined;
  const prefs = loadPrefs<MealDetails>("meal");
  const [mealType, setMealType] = useState<MealType>(prev?.meal_type ?? mealTypeForNow());
  const [grams, setGrams] = useState<number | undefined>(prev ? prev.grams : prefs.grams ?? pet?.food_per_meal_g ?? undefined);
  const [appetite, setAppetite] = useState<Appetite | undefined>(prev ? prev.appetite : "all");
  const [food, setFood] = useState(prev?.food ?? prefs.food ?? pet?.food_brand ?? "");
  const [at, setAt] = useState(edit?.occurred_at ?? new Date().toISOString());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, run } = useSaver(onDone);

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : "Log meal"}
      onSubmit={() => {
        const details = clean<MealDetails>({ meal_type: mealType, grams, appetite, food: food.trim() || undefined });
        if (!edit) savePrefs("meal", { grams, food: food.trim() || undefined });
        return run(
          () =>
            edit
              ? updateRow("activities", edit.id, { details, occurred_at: at, notes: notes.trim() || null })
              : insertRow("activities", { pet_id: pet!.id, category: "meal", occurred_at: at, details, notes: notes.trim() || null }),
          { message: edit ? "Meal updated" : `${MEAL_TYPES.find((m) => m.value === mealType)?.label} logged`, undo: edit ? undefined : { table: "activities" } },
        );
      }}
    >
      <Field label="Meal">
        <ChoiceChips columns={4} size="sm" options={MEAL_TYPES} value={mealType} onChange={(v) => v && setMealType(v)} />
      </Field>
      <Field label="Amount">
        <Stepper value={grams} onChange={setGrams} unit="g" step={5} presets={[20, 30, 40, 50, 60]} />
      </Field>
      <Field label="Appetite">
        <ChoiceChips columns={4} size="sm" options={APPETITES} value={appetite} onChange={setAppetite} allowEmpty />
      </Field>
      <Field label="Food">
        <Input value={food} maxLength={80} placeholder="e.g. Royal Canin Mini Puppy" onChange={(e) => setFood(e.target.value)} />
      </Field>
      <WhenField value={at} onChange={setAt} quick={!edit} />
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Toilet
// ---------------------------------------------------------------------------
export function ToiletForm({ edit, onDone }: FormProps<Activity>) {
  const pet = usePet();
  const prev = edit ? (edit.details as ToiletDetails) : undefined;
  const prefs = loadPrefs<ToiletDetails>("toilet");
  const [type, setType] = useState<ToiletType>(prev?.type ?? prefs.type ?? "wee");
  const [location, setLocation] = useState<ToiletLocation>(prev?.location ?? prefs.location ?? "outdoors");
  const [accident, setAccident] = useState(prev ? prev.outcome === "accident" : false);
  const [consistency, setConsistency] = useState<Consistency | undefined>(prev?.consistency);
  const [at, setAt] = useState(edit?.occurred_at ?? new Date().toISOString());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, run } = useSaver(onDone);
  const hasPoo = type !== "wee";

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : accident ? "Log accident" : "Log toilet"}
      onSubmit={() => {
        const details = clean<ToiletDetails>({
          type,
          location,
          outcome: accident ? "accident" : "success",
          consistency: hasPoo ? consistency : undefined,
        });
        if (!edit) savePrefs("toilet", { type, location });
        return run(
          () =>
            edit
              ? updateRow("activities", edit.id, { details, occurred_at: at, notes: notes.trim() || null })
              : insertRow("activities", { pet_id: pet!.id, category: "toilet", occurred_at: at, details, notes: notes.trim() || null }),
          {
            message: edit ? "Toilet entry updated" : accident ? "Accident logged — it happens" : "Toilet logged",
            undo: edit ? undefined : { table: "activities" },
          },
        );
      }}
    >
      <Field label="What">
        <ChoiceChips columns={3} options={TOILET_TYPES} value={type} onChange={(v) => v && setType(v)} />
      </Field>
      <Field label="Where">
        <ChoiceChips
          columns={3}
          options={TOILET_LOCATIONS}
          value={location}
          onChange={(v) => {
            if (!v) return;
            setLocation(v);
            setAccident(v === "indoors");
          }}
        />
      </Field>
      <div className="mb-5">
        <ToggleRow
          label="It was an accident"
          description={accident ? "Logged as an accident." : "Logged as a success."}
          checked={accident}
          onChange={setAccident}
          tone="clay"
        />
      </div>
      {hasPoo && (
        <Field label="Poo consistency">
          <ChoiceChips columns={4} size="sm" options={CONSISTENCIES} value={consistency} onChange={setConsistency} allowEmpty />
        </Field>
      )}
      <WhenField value={at} onChange={setAt} quick={!edit} />
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Sleep (start now / wake up / past sleep, crosses midnight)
// ---------------------------------------------------------------------------
const SETTLED_OPTIONS: { value: "yes" | "no"; label: string }[] = [
  { value: "yes", label: "Settled himself" },
  { value: "no", label: "Needed help" },
];

export function SleepForm({
  edit,
  onDone,
  ongoing,
}: FormProps<Activity> & { ongoing?: Activity }) {
  const pet = usePet();
  const activities = useRows("activities");
  const prev = edit ? (edit.details as SleepDetails) : undefined;
  const prefs = loadPrefs<SleepDetails>("sleep");
  const [mode, setMode] = useState<"now" | "past">(edit ? "past" : "now");
  const [kind, setKind] = useState<SleepKind>(() => prev?.kind ?? defaultSleepKind(activities));
  const [location, setLocation] = useState<SleepLocation | undefined>(prev ? prev.location : prefs.location ?? "crate");
  const [crated, setCrated] = useState<boolean>(prev?.crated ?? prefs.crated ?? true);
  const [settled, setSettled] = useState<"yes" | "no" | undefined>(
    prev?.settled === true ? "yes" : prev?.settled === false ? "no" : undefined,
  );
  const [whining, setWhining] = useState<Whining | undefined>(prev?.whining);
  const [start, setStart] = useState(edit?.occurred_at ?? new Date(Date.now() - 60 * 60_000).toISOString());
  const [end, setEnd] = useState<string | null>(edit ? edit.ended_at : new Date().toISOString());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, setError, run } = useSaver(onDone);

  // Waking up from an ongoing sleep is its own, one-tap flow.
  if (ongoing && !edit) return <WakeForm sleep={ongoing} onDone={onDone} />;

  const details = (): SleepDetails =>
    clean<SleepDetails>({
      kind,
      location,
      crated: location === "crate" ? crated : undefined,
      settled: settled === undefined ? undefined : settled === "yes",
      whining,
    });

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : mode === "now" ? "Start sleep" : "Log sleep"}
      onSubmit={() => {
        const s = mode === "now" && !edit ? new Date().toISOString() : start;
        const e = mode === "now" && !edit ? null : end;
        if (e && new Date(e) <= new Date(s)) return setError("He has to wake up after he falls asleep.");
        if (e && minutesBetween(s, e) > 24 * 60) return setError("A single sleep can't be longer than 24 hours.");
        if (!edit) savePrefs("sleep", { location, crated });
        return run(
          () =>
            edit
              ? updateRow("activities", edit.id, { details: details(), occurred_at: s, ended_at: e, notes: notes.trim() || null })
              : insertRow("activities", {
                  pet_id: pet!.id,
                  category: "sleep",
                  occurred_at: s,
                  ended_at: e,
                  details: details(),
                  notes: notes.trim() || null,
                }),
          {
            message: edit ? "Sleep updated" : mode === "now" ? "Sweet dreams, sleep timer started" : "Sleep logged",
            undo: edit ? undefined : { table: "activities" },
          },
        );
      }}
    >
      {!edit && (
        <Field>
          <ChoiceChips
            columns={2}
            options={[
              { value: "now", label: "Falling asleep now" },
              { value: "past", label: "Log a past sleep" },
            ]}
            value={mode}
            onChange={(v) => v && setMode(v as "now" | "past")}
          />
        </Field>
      )}
      <Field label="Type">
        <ChoiceChips
          columns={2}
          size="sm"
          options={[
            { value: "nap", label: "Nap" },
            { value: "overnight", label: "Overnight" },
          ]}
          value={kind}
          onChange={(v) => v && setKind(v as SleepKind)}
        />
      </Field>
      <Field label="Where">
        <ChoiceChips columns={3} size="sm" options={SLEEP_LOCATIONS} value={location} onChange={setLocation} allowEmpty />
      </Field>
      {location === "crate" && (
        <div className="mb-5">
          <ToggleRow
            label="Crate door closed"
            description={crated ? "Crated" : "Door open — free to come and go"}
            checked={crated}
            onChange={setCrated}
          />
        </div>
      )}
      {(mode === "past" || edit) && (
        <>
          <WhenField label="Fell asleep" value={start} onChange={setStart} quick={false} />
          {edit && !end ? (
            <div className="mb-5 flex items-center justify-between rounded-2xl bg-sleep-soft px-4 py-3 text-sm text-sleep">
              <span>Still asleep</span>
              <button type="button" className="font-semibold underline" onClick={() => setEnd(new Date().toISOString())}>
                Set wake time
              </button>
            </div>
          ) : (
            <WhenField label="Woke up" value={end ?? new Date().toISOString()} onChange={setEnd} quick={false} />
          )}
        </>
      )}
      <Field label="Settling">
        <ChoiceChips columns={2} size="sm" options={SETTLED_OPTIONS} value={settled} onChange={setSettled} allowEmpty />
      </Field>
      <Field label="Whining">
        <ChoiceChips columns={3} size="sm" options={WHINING} value={whining} onChange={setWhining} allowEmpty />
      </Field>
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

function WakeForm({ sleep, onDone }: { sleep: Activity; onDone: () => void }) {
  const d = sleep.details as SleepDetails;
  const [end, setEnd] = useState(new Date().toISOString());
  const [settled, setSettled] = useState<"yes" | "no" | undefined>(
    d.settled === true ? "yes" : d.settled === false ? "no" : undefined,
  );
  const [whining, setWhining] = useState<Whining | undefined>(d.whining);
  const { saving, error, setError, run } = useSaver(onDone);
  const mins = minutesBetween(sleep.occurred_at, end);

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel="He's awake"
      onSubmit={() => {
        if (new Date(end) <= new Date(sleep.occurred_at)) return setError("Wake time must be after he fell asleep.");
        if (mins > 24 * 60) return setError("A single sleep can't be longer than 24 hours.");
        const details = clean<SleepDetails>({
          ...d,
          settled: settled === undefined ? undefined : settled === "yes",
          whining,
        });
        return run(() => updateRow("activities", sleep.id, { ended_at: end, details }), {
          message: `Good morning, Ralph — slept ${fmtDuration(Math.max(0, mins))}`,
        });
      }}
    >
      <div className="mb-5 rounded-3xl bg-sleep-soft px-5 py-4 text-sleep">
        <p className="text-sm">Asleep since {fmtTime(sleep.occurred_at)}</p>
        <p className="font-display text-3xl font-semibold tabular">{fmtDuration(Math.max(0, mins))}</p>
      </div>
      <WhenField label="Woke up" value={end} onChange={setEnd} />
      <Field label="Settling">
        <ChoiceChips columns={2} size="sm" options={SETTLED_OPTIONS} value={settled} onChange={setSettled} allowEmpty />
      </Field>
      <Field label="Whining">
        <ChoiceChips columns={3} size="sm" options={WHINING} value={whining} onChange={setWhining} allowEmpty />
      </Field>
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Play / walk / enrichment
// ---------------------------------------------------------------------------
export function ActivityForm({ edit, onDone }: FormProps<Activity>) {
  const pet = usePet();
  const prev = edit ? (edit.details as PlayDetails) : undefined;
  const prefs = loadPrefs<PlayDetails>("activity");
  const [type, setType] = useState<PlayType>(prev?.type ?? prefs.type ?? "play");
  const [duration, setDuration] = useState<number | undefined>(prev ? prev.duration_min : prefs.duration_min ?? 15);
  const [setting, setSetting] = useState<"indoor" | "outdoor" | undefined>(prev ? prev.setting : prefs.setting ?? "indoor");
  const [energy, setEnergy] = useState<Energy | undefined>(prev?.energy);
  const [at, setAt] = useState(edit?.occurred_at ?? new Date().toISOString());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, run } = useSaver(onDone);

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : "Log activity"}
      onSubmit={() => {
        const details = clean<PlayDetails>({ type, duration_min: duration || undefined, setting, energy });
        if (!edit) savePrefs("activity", { type, duration_min: duration, setting });
        return run(
          () =>
            edit
              ? updateRow("activities", edit.id, { details, occurred_at: at, notes: notes.trim() || null })
              : insertRow("activities", { pet_id: pet!.id, category: "activity", occurred_at: at, details, notes: notes.trim() || null }),
          { message: edit ? "Activity updated" : `${PLAY_TYPES.find((p) => p.value === type)?.label} logged`, undo: edit ? undefined : { table: "activities" } },
        );
      }}
    >
      <Field label="What">
        <ChoiceChips columns={3} options={PLAY_TYPES} value={type} onChange={(v) => v && setType(v)} />
      </Field>
      <Field label="How long">
        <Stepper value={duration} onChange={setDuration} unit="min" step={5} min={1} max={600} presets={[5, 10, 15, 20, 30, 45]} />
      </Field>
      <Field label="Setting">
        <ChoiceChips
          columns={2}
          size="sm"
          options={[
            { value: "indoor", label: "Indoors" },
            { value: "outdoor", label: "Outdoors" },
          ]}
          value={setting}
          onChange={(v) => setSetting(v as "indoor" | "outdoor" | undefined)}
          allowEmpty
        />
      </Field>
      <Field label="Energy">
        <ChoiceChips columns={3} size="sm" options={ENERGY} value={energy} onChange={setEnergy} allowEmpty />
      </Field>
      <WhenField label="Started" value={at} onChange={setAt} quick={!edit} />
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Training session
// ---------------------------------------------------------------------------
export function TrainingForm({ edit, onDone, skillId }: FormProps<TrainingSession> & { skillId?: string }) {
  const pet = usePet();
  const skills = useActiveSkills();
  const prefs = loadPrefs<{ skill_id: string; duration_min: number }>("training");
  const [skill, setSkill] = useState<string | undefined>(
    edit?.skill_id ?? skillId ?? (skills.some((s) => s.id === prefs.skill_id) ? prefs.skill_id : skills[0]?.id),
  );
  const [duration, setDuration] = useState<number | undefined>(edit ? edit.duration_min ?? undefined : prefs.duration_min ?? 5);
  const [success, setSuccess] = useState<1 | 2 | 3 | 4 | undefined>(edit?.success ?? 3);
  const [at, setAt] = useState(edit?.occurred_at ?? new Date().toISOString());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const [adding, setAdding] = useState(false);
  const [newSkill, setNewSkill] = useState("");
  const { saving, error, setError, run } = useSaver(onDone);
  const options = useMemo(() => skills.map((s) => ({ value: s.id, label: s.name })), [skills]);

  async function addSkill() {
    const name = newSkill.trim();
    if (!name || !pet) return;
    const res = await insertRow("training_skills", {
      pet_id: pet.id,
      name,
      status: "not_started",
      sort_order: (skills.at(-1)?.sort_order ?? 0) + 10,
      is_default: false,
    });
    if (res.ok) {
      setSkill(res.id);
      setNewSkill("");
      setAdding(false);
    } else setError(res.error);
  }

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : "Log training"}
      onSubmit={() => {
        if (!skill) return setError("Pick the skill you practised.");
        if (!success) return setError("How did it go?");
        if (!edit) savePrefs("training", { skill_id: skill, duration_min: duration });
        const name = skills.find((s) => s.id === skill)?.name ?? "Training";
        return run(
          () =>
            edit
              ? updateRow("training_sessions", edit.id, {
                  skill_id: skill,
                  duration_min: duration ?? null,
                  success,
                  occurred_at: at,
                  notes: notes.trim() || null,
                })
              : insertRow("training_sessions", {
                  pet_id: pet!.id,
                  skill_id: skill,
                  duration_min: duration ?? null,
                  success,
                  occurred_at: at,
                  notes: notes.trim() || null,
                }),
          { message: edit ? "Session updated" : `${name} session logged`, undo: edit ? undefined : { table: "training_sessions" } },
        );
      }}
    >
      <Field label="Skill">
        <ChoiceChips size="sm" options={options} value={skill} onChange={setSkill} />
        {adding ? (
          <div className="mt-2 flex gap-2">
            <Input autoFocus value={newSkill} maxLength={60} placeholder="New skill, e.g. Paw" onChange={(e) => setNewSkill(e.target.value)} />
            <Button type="button" variant="secondary" className="h-12" onClick={() => void addSkill()}>
              Add
            </Button>
          </div>
        ) : (
          <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary" onClick={() => setAdding(true)}>
            <Plus className="size-4" /> New skill
          </button>
        )}
      </Field>
      <Field label="How did it go?">
        <ChoiceChips columns={2} size="sm" options={SUCCESS_LEVELS} value={success} onChange={setSuccess} />
      </Field>
      <Field label="Duration">
        <Stepper value={duration} onChange={setDuration} unit="min" step={1} min={1} max={240} presets={[2, 5, 10, 15]} />
      </Field>
      <WhenField value={at} onChange={setAt} quick={!edit} />
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Weight
// ---------------------------------------------------------------------------
export function WeightForm({ edit, onDone }: FormProps<WeightRecord>) {
  const pet = usePet();
  const [kg, setKg] = useState(edit ? String(edit.weight_kg) : "");
  const [day, setDay] = useState(edit?.measured_on ?? todayKey());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, setError, run } = useSaver(onDone);

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : "Save weight"}
      onSubmit={() => {
        const value = parseFloat(kg.replace(",", "."));
        if (!Number.isFinite(value) || value <= 0 || value >= 60) return setError("Enter a weight in kilograms, e.g. 2.4");
        return run(
          () =>
            edit
              ? updateRow("weight_records", edit.id, { weight_kg: value, measured_on: day, notes: notes.trim() || null })
              : insertRow("weight_records", { pet_id: pet!.id, weight_kg: value, measured_on: day, notes: notes.trim() || null }),
          { message: edit ? "Weight updated" : "Weight saved", undo: edit ? undefined : { table: "weight_records" } },
        );
      }}
    >
      <Field label="Weight">
        <label className="flex h-16 items-center justify-center gap-2 rounded-2xl border border-input bg-card focus-within:border-primary">
          <input
            autoFocus={!edit}
            inputMode="decimal"
            className="w-28 bg-transparent text-center font-display text-3xl font-semibold tabular outline-none"
            placeholder="0.0"
            value={kg}
            onChange={(e) => setKg(e.target.value.replace(/[^0-9.,]/g, ""))}
          />
          <span className="text-muted-foreground">kg</span>
        </label>
      </Field>
      <DateField label="Weighed on" value={day} onChange={setDay} max={todayKey()} />
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}

// ---------------------------------------------------------------------------
// Reminder
// ---------------------------------------------------------------------------
const REPEATS: { value: ReminderRepeat; label: string }[] = [
  { value: "none", label: "Once" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

export function ReminderForm({ edit, onDone, due: initialDue }: FormProps<Reminder> & { due?: string }) {
  const pet = usePet();
  const [title, setTitle] = useState(edit?.title ?? "");
  const [due, setDue] = useState(edit?.due_at ?? initialDue ?? new Date(Date.now() + 24 * 60 * 60_000).toISOString());
  const [repeat, setRepeat] = useState<ReminderRepeat>(edit?.repeat ?? "none");
  const [alertBefore, setAlertBefore] = useState<ReminderAlert>(edit?.alert_before_minutes ?? 0);
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const { saving, error, setError, run } = useSaver(onDone);

  return (
    <FormShell
      saving={saving}
      error={error}
      submitLabel={edit ? "Save changes" : "Add reminder"}
      extraActions={
        edit ? (
          <Button
            type="button"
            variant="danger"
            size="lg"
            onClick={() =>
              void run(() => deleteRow("reminders", edit.id), { message: "Reminder removed" })
            }
          >
            Delete
          </Button>
        ) : undefined
      }
      onSubmit={() => {
        if (!title.trim()) return setError("What should we remind you about?");
        return run(
          () =>
            edit
              ? updateRow("reminders", edit.id, { title: title.trim(), due_at: due, repeat, alert_before_minutes: alertBefore, notes: notes.trim() || null })
              : insertRow("reminders", {
                  pet_id: pet?.id ?? null,
                  title: title.trim(),
                  due_at: due,
                  repeat,
                  alert_before_minutes: alertBefore,
                  notes: notes.trim() || null,
                }),
          { message: edit ? "Reminder updated" : "Reminder added", undo: edit ? undefined : { table: "reminders" } },
        );
      }}
    >
      <Field label="Reminder">
        <Input autoFocus={!edit} value={title} maxLength={80} placeholder="e.g. Worming tablet, Vet check-up" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <WhenField label="Due" value={due} onChange={setDue} quick={false} future />
      <Field label="Phone alert" hint="Goes to phones with notifications turned on in Settings.">
        <ChoiceChips size="sm" options={REMINDER_ALERTS} value={alertBefore} onChange={(v) => v != null && setAlertBefore(v)} />
      </Field>
      <Field label="Repeats">
        <ChoiceChips columns={4} size="sm" options={REPEATS} value={repeat} onChange={(v) => v && setRepeat(v)} />
      </Field>
      <NotesField value={notes} onChange={setNotes} />
    </FormShell>
  );
}
