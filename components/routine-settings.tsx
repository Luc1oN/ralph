"use client";

import { useMemo, useState } from "react";
import { ChevronRight, Droplets, Scale, Utensils } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChoiceChips, ToggleRow } from "@/components/ui/chips";
import { Field, FormError, Input } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { hhmm, mealSlotName, mealTimesFor, sortedMealTimes, weighInLabel, WEEKDAYS } from "@/lib/routine";
import { usualToiletGap } from "@/lib/stats";
import { updateRow, useRows } from "@/lib/store";
import { fmtDuration } from "@/lib/time";
import type { Pet } from "@/lib/types";

const ALERTS_HINT = "Alerts go to every phone in the household that has notifications turned on in Settings → Notifications.";

/** Settings → Routine: meal times, toilet breaks and the weekly weigh-in, with their phone alerts. */
export function RoutineCard({ pet }: { pet: Pet }) {
  const [sheet, setSheet] = useState<null | "meals" | "toilet" | "weigh">(null);
  const activities = useRows("activities");
  const usualGap = useMemo(() => usualToiletGap(activities), [activities]);
  const times = sortedMealTimes(pet.meal_times);
  const weigh = weighInLabel(pet.weigh_in_day, pet.weigh_in_time);
  const mealAlerts = [pet.meal_alerts && "alerts on", pet.meal_missed_alerts && "missed‑meal nudge"].filter(Boolean).join(", ");
  const toiletDetail = [usualGap ? `Usually every ${fmtDuration(usualGap)}` : null, pet.toilet_alerts ? "alert on" : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Card className="p-2">
        <Row
          icon={<Utensils className="size-4" />}
          title="Meal times"
          detail={times.length ? [times.join(" · "), mealAlerts].filter(Boolean).join(" · ") : "Set them to get meal reminders"}
          onClick={() => setSheet("meals")}
        />
        <Row
          icon={<Droplets className="size-4" />}
          title="Toilet breaks"
          detail={toiletDetail || "Get an alert when he's due out"}
          onClick={() => setSheet("toilet")}
        />
        <Row
          icon={<Scale className="size-4" />}
          title="Weekly weigh-in"
          detail={weigh ? [weigh, pet.weigh_in_alerts && "alert on"].filter(Boolean).join(" · ") : "Pick a day to get a weigh-in reminder"}
          onClick={() => setSheet("weigh")}
        />
      </Card>
      <Sheet open={sheet === "meals"} onOpenChange={(o) => !o && setSheet(null)} title="Meal times">
        <MealsForm key={pet.updated_at} pet={pet} onDone={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "toilet"} onOpenChange={(o) => !o && setSheet(null)} title="Toilet breaks">
        <ToiletForm key={pet.updated_at} pet={pet} usualGap={usualGap} onDone={() => setSheet(null)} />
      </Sheet>
      <Sheet open={sheet === "weigh"} onOpenChange={(o) => !o && setSheet(null)} title="Weekly weigh-in">
        <WeighInForm key={pet.updated_at} pet={pet} onDone={() => setSheet(null)} />
      </Sheet>
    </>
  );
}

function Row({ icon, title, detail, onClick }: { icon: React.ReactNode; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-muted/60">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary-soft text-primary">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-[13px] text-muted-foreground">{detail}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
    </button>
  );
}

function MealsForm({ pet, onDone }: { pet: Pet; onDone: () => void }) {
  const [count, setCount] = useState(pet.meals_per_day);
  const [times, setTimes] = useState(() => mealTimesFor(pet.meals_per_day, pet.meal_times));
  const [alerts, setAlerts] = useState(pet.meal_alerts);
  const [missed, setMissed] = useState(pet.meal_missed_alerts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (times.some((t) => !/^\d\d:\d\d$/.test(t))) return setError("Pick a time for each meal.");
    const sorted = [...times].sort();
    if (new Set(sorted).size !== sorted.length) return setError("Two meals have the same time.");
    setBusy(true);
    setError(null);
    const res = await updateRow("pets", pet.id, {
      meals_per_day: count,
      meal_times: sorted,
      meal_alerts: alerts,
      meal_missed_alerts: missed,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success("Meal times saved");
    onDone();
  }

  return (
    <div>
      <Field label="Meals a day">
        <ChoiceChips
          columns={3}
          size="sm"
          options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
          value={count}
          onChange={(v) => {
            if (!v) return;
            setCount(v);
            setTimes(mealTimesFor(v, pet.meal_times));
          }}
        />
      </Field>
      <div className="mb-5 space-y-2">
        {times.map((t, i) => (
          <label key={i} className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-card px-4 py-2">
            <span className="text-[15px] font-medium">{mealSlotName(i, times.length)}</span>
            <Input
              type="time"
              className="w-32 text-center"
              value={t}
              onChange={(e) => setTimes((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </label>
        ))}
      </div>
      <div className="mb-2 space-y-2">
        <ToggleRow label="Alert at meal times" description="Skipped if he's already been fed." checked={alerts} onChange={setAlerts} />
        <ToggleRow
          label="Nudge if a meal isn't logged"
          description="30 minutes after the meal time, if nothing's been logged."
          checked={missed}
          onChange={setMissed}
        />
      </div>
      <p className="mb-5 text-xs text-muted-foreground">{ALERTS_HINT}</p>
      <FormError>{error}</FormError>
      <Button size="lg" className="w-full" loading={busy} onClick={() => void save()}>
        Save meal times
      </Button>
    </div>
  );
}

function ToiletForm({ pet, usualGap, onDone }: { pet: Pet; usualGap: number | null; onDone: () => void }) {
  const [alerts, setAlerts] = useState(pet.toilet_alerts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await updateRow("pets", pet.id, { toilet_alerts: alerts });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success(alerts ? "Toilet alerts on" : "Toilet alerts off");
    onDone();
  }

  return (
    <div>
      <p className="mb-4 text-[15px] leading-relaxed">
        {usualGap
          ? `Over the past week he's needed to go about every ${fmtDuration(usualGap)} while he's up and about. This updates as you log trips.`
          : "RALPH learns how often he needs to go from the toilet trips you log. It needs about a day's worth first."}
      </p>
      <div className="mb-2">
        <ToggleRow
          label="Alert when he's due out"
          description="Once he's gone his usual time since the last trip. Not while he's asleep."
          checked={alerts}
          onChange={setAlerts}
        />
      </div>
      <p className="mb-5 text-xs text-muted-foreground">{ALERTS_HINT}</p>
      <FormError>{error}</FormError>
      <Button size="lg" className="w-full" loading={busy} onClick={() => void save()}>
        Save
      </Button>
    </div>
  );
}

function WeighInForm({ pet, onDone }: { pet: Pet; onDone: () => void }) {
  const [day, setDay] = useState<number>(pet.weigh_in_day ?? 7);
  const [time, setTime] = useState(hhmm(pet.weigh_in_time ?? "10:00"));
  const [alerts, setAlerts] = useState(pet.weigh_in_alerts || pet.weigh_in_day == null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!/^\d\d:\d\d$/.test(time)) return setError("Pick a time.");
    setBusy(true);
    setError(null);
    const res = await updateRow("pets", pet.id, { weigh_in_day: day, weigh_in_time: time, weigh_in_alerts: alerts });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    toast.success("Weigh-in day saved");
    onDone();
  }

  return (
    <div>
      <Field label="Day">
        <ChoiceChips columns={7} size="sm" options={WEEKDAYS.map((w) => ({ value: w.value, label: w.label }))} value={day} onChange={(v) => v && setDay(v)} />
      </Field>
      <Field label="Time">
        <Input type="time" className="w-32 text-center" value={time} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <div className="mb-2">
        <ToggleRow
          label="Alert on weigh-in day"
          description="Skipped if he's been weighed in the past week."
          checked={alerts}
          onChange={setAlerts}
        />
      </div>
      <p className="mb-5 text-xs text-muted-foreground">{ALERTS_HINT}</p>
      <FormError>{error}</FormError>
      <Button size="lg" className="w-full" loading={busy} onClick={() => void save()}>
        Save weigh-in day
      </Button>
    </div>
  );
}
