"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Clock, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { IconChip, MemberAvatar } from "@/components/ui/misc";
import { StorageImage } from "@/components/storage-image";
import { ActivityForm, MealForm, ReminderForm, SleepForm, ToiletForm, TrainingForm, WeightForm } from "./forms";
import { MemoryForm } from "./memory-form";
import {
  APPETITES,
  CONSISTENCIES,
  ENERGY,
  KIND_META,
  MEAL_TYPES,
  MEMORY_CATEGORIES,
  PLAY_ICONS,
  SLEEP_LOCATIONS,
  SUCCESS_LEVELS,
  TOILET_LOCATIONS,
  WHINING,
  labelOf,
  type FeedEntry,
} from "@/lib/domain";
import { useMembers } from "@/lib/hooks";
import { deletePhoto } from "@/lib/media";
import { deleteRow, getRow, restoreRow, useRows, useStore } from "@/lib/store";
import { dayKey, fmtDate, fmtDateTime, fmtDuration, fmtTime, minutesBetween } from "@/lib/time";
import type {
  Activity,
  MealDetails,
  Memory,
  PlayDetails,
  Reminder,
  SleepDetails,
  ToiletDetails,
  TrainingSession,
  WeightRecord,
} from "@/lib/types";

export type LogRequest =
  | { kind: "meal" | "toilet" | "activity"; edit?: Activity }
  | { kind: "sleep"; edit?: Activity }
  | { kind: "training"; edit?: TrainingSession; skillId?: string }
  | { kind: "memory"; edit?: Memory; milestone?: boolean; title?: string }
  | { kind: "weight"; edit?: WeightRecord }
  | { kind: "reminder"; edit?: Reminder; due?: string }
  | { kind: "detail"; entry: FeedEntry };

type Ctx = { open: (req: LogRequest) => void; close: () => void };
const LogSheetContext = createContext<Ctx | null>(null);

export function useLogSheet() {
  const v = useContext(LogSheetContext);
  if (!v) throw new Error("useLogSheet must be used inside LogSheetProvider");
  return v;
}

const TITLES: Record<Exclude<LogRequest["kind"], "detail">, [string, string]> = {
  meal: ["Log a meal", "Edit meal"],
  toilet: ["Toilet", "Edit toilet entry"],
  sleep: ["Sleep", "Edit sleep"],
  activity: ["Play & walks", "Edit activity"],
  training: ["Training session", "Edit session"],
  memory: ["New memory", "Edit memory"],
  weight: ["Log weight", "Edit weight"],
  reminder: ["New reminder", "Edit reminder"],
};

export function LogSheetProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<LogRequest | null>(null);
  const [open, setOpen] = useState(false);
  const activities = useRows("activities");
  const ongoingSleep = useMemo(() => activities.find((a) => a.category === "sleep" && !a.ended_at), [activities]);

  const show = useCallback((r: LogRequest) => {
    setReq(r);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ open: show, close }), [show, close]);

  // Tapping a meal, toilet or weigh-in alert opens RALPH at ?log=meal, ?log=toilet or ?log=weight: open that form once
  // the data is in, and take the request out of the address so a reload doesn't open it again.
  const status = useStore((s) => s.status);
  useEffect(() => {
    if (status !== "ready") return;
    const url = new URL(window.location.href);
    const kind = url.searchParams.get("log");
    if (kind !== "meal" && kind !== "toilet" && kind !== "weight") return;
    url.searchParams.delete("log");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    show({ kind });
  }, [status, show]);

  let title = "";
  let body: ReactNode = null;
  if (req) {
    if (req.kind === "detail") {
      title = req.entry.title;
      body = <EntryDetail entry={req.entry} onEdit={show} onDone={close} />;
    } else {
      const isEdit = Boolean(req.edit);
      title = TITLES[req.kind][isEdit ? 1 : 0];
      if (req.kind === "sleep" && !isEdit && ongoingSleep) title = "Wake up";
      switch (req.kind) {
        case "meal":
          body = <MealForm edit={req.edit} onDone={close} />;
          break;
        case "toilet":
          body = <ToiletForm edit={req.edit} onDone={close} />;
          break;
        case "sleep":
          body = <SleepForm edit={req.edit} onDone={close} ongoing={ongoingSleep} />;
          break;
        case "activity":
          body = <ActivityForm edit={req.edit} onDone={close} />;
          break;
        case "training":
          body = <TrainingForm edit={req.edit} onDone={close} skillId={req.skillId} />;
          break;
        case "memory":
          body = <MemoryForm edit={req.edit} onDone={close} milestone={req.milestone} milestoneTitle={req.title} />;
          break;
        case "weight":
          body = <WeightForm edit={req.edit} onDone={close} />;
          break;
        case "reminder":
          body = <ReminderForm edit={req.edit} due={req.due} onDone={close} />;
          break;
      }
    }
  }

  return (
    <LogSheetContext.Provider value={value}>
      {children}
      <Sheet open={open} onOpenChange={setOpen} title={title}>
        {/* key remounts the form for each request so state starts fresh */}
        <div key={req ? JSON.stringify([req.kind, "edit" in req ? req.edit?.id : null, "entry" in req ? req.entry.key : null]) : "none"}>
          {body}
        </div>
      </Sheet>
    </LogSheetContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Entry detail: every field, who logged/edited it, edit + delete (with Undo).
// ---------------------------------------------------------------------------
function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/70 py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-[15px] font-medium">{value}</span>
    </div>
  );
}

function detailRows(entry: FeedEntry, skillName: (id: string) => string | undefined): ReactNode {
  const src = entry.source;
  if (src.table === "activities") {
    const a = src.row;
    if (a.category === "meal") {
      const d = a.details as MealDetails;
      return (
        <>
          <Row label="Meal" value={labelOf(MEAL_TYPES, d.meal_type)} />
          <Row label="Amount" value={d.grams != null ? `${d.grams} g` : null} />
          <Row label="Food" value={d.food} />
          <Row label="Appetite" value={labelOf(APPETITES, d.appetite)} />
          <Row label="Time" value={fmtDateTime(a.occurred_at)} />
        </>
      );
    }
    if (a.category === "toilet") {
      const d = a.details as ToiletDetails;
      return (
        <>
          <Row label="What" value={d.type === "both" ? "Wee & poo" : d.type === "wee" ? "Wee" : "Poo"} />
          <Row label="Where" value={labelOf(TOILET_LOCATIONS, d.location)} />
          <Row
            label="Outcome"
            value={d.outcome === "accident" ? <span className="text-clay">Accident</span> : <span className="text-sage">Success</span>}
          />
          <Row label="Consistency" value={labelOf(CONSISTENCIES, d.consistency)} />
          <Row label="Time" value={fmtDateTime(a.occurred_at)} />
        </>
      );
    }
    if (a.category === "sleep") {
      const d = a.details as SleepDetails;
      return (
        <>
          <Row label="Type" value={d.kind === "overnight" ? "Overnight" : "Nap"} />
          <Row label="Fell asleep" value={fmtDateTime(a.occurred_at)} />
          <Row label="Woke up" value={a.ended_at ? fmtDateTime(a.ended_at) : "Still asleep"} />
          <Row label="Duration" value={fmtDuration(minutesBetween(a.occurred_at, a.ended_at ?? new Date()))} />
          <Row label="Where" value={labelOf(SLEEP_LOCATIONS, d.location)} />
          <Row label="Crate door" value={d.crated === undefined ? null : d.crated ? "Closed" : "Open"} />
          <Row label="Settling" value={d.settled === undefined ? null : d.settled ? "Settled himself" : "Needed help"} />
          <Row label="Whining" value={labelOf(WHINING, d.whining)} />
        </>
      );
    }
    const d = a.details as PlayDetails;
    return (
      <>
        <Row label="Duration" value={d.duration_min != null ? fmtDuration(d.duration_min) : null} />
        <Row label="Setting" value={d.setting === "indoor" ? "Indoors" : d.setting === "outdoor" ? "Outdoors" : null} />
        <Row label="Energy" value={labelOf(ENERGY, d.energy)} />
        <Row label="Started" value={fmtDateTime(a.occurred_at)} />
      </>
    );
  }
  if (src.table === "training_sessions") {
    const s = src.row;
    return (
      <>
        <Row label="Skill" value={skillName(s.skill_id)} />
        <Row label="Result" value={SUCCESS_LEVELS.find((x) => x.value === s.success)?.label} />
        <Row label="Duration" value={s.duration_min != null ? fmtDuration(s.duration_min) : null} />
        <Row label="Time" value={fmtDateTime(s.occurred_at)} />
      </>
    );
  }
  if (src.table === "weight_records") {
    const w = src.row;
    return (
      <>
        <Row label="Weight" value={`${w.weight_kg} kg`} />
        <Row label="Weighed on" value={fmtDate(w.measured_on)} />
      </>
    );
  }
  const m = src.row;
  return (
    <>
      <Row label="Date" value={fmtDate(m.taken_on)} />
      <Row label="Category" value={labelOf(MEMORY_CATEGORIES, m.category)} />
      <Row label="Milestone" value={m.is_milestone ? m.milestone_title : null} />
    </>
  );
}

function EntryDetail({
  entry,
  onEdit,
  onDone,
}: {
  entry: FeedEntry;
  onEdit: (req: LogRequest) => void;
  onDone: () => void;
}) {
  const members = useMembers();
  const skills = useRows("training_skills");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const meta = KIND_META[entry.kind];
  const src = entry.source;
  const Icon =
    src.table === "activities" && src.row.category === "activity"
      ? PLAY_ICONS[(src.row.details as PlayDetails).type]
      : meta.icon;
  const name = (id: string | null) => members.find((m) => m.id === id)?.display_name ?? "Someone";
  const edited =
    entry.updated_by &&
    Math.abs(new Date(entry.updated_at).getTime() - new Date(entry.created_at).getTime()) > 5_000;
  // Always act on the freshest copy (it may have changed on the other phone).
  const fresh = getRow(src.table, src.row.id) ?? src.row;

  function edit() {
    switch (src.table) {
      case "activities":
        onEdit({ kind: (fresh as Activity).category, edit: fresh as Activity });
        break;
      case "training_sessions":
        onEdit({ kind: "training", edit: fresh as TrainingSession });
        break;
      case "weight_records":
        onEdit({ kind: "weight", edit: fresh as WeightRecord });
        break;
      case "memories":
        onEdit({ kind: "memory", edit: fresh as Memory });
        break;
    }
  }

  async function remove() {
    if (!confirming) return setConfirming(true);
    setBusy(true);
    const res = await deleteRow(src.table, src.row.id);
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onDone();
    const photo = src.table === "memories" ? (fresh as Memory).photo_path : null;
    toast("Entry deleted", {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => void restoreRow(src.table, fresh as never),
      },
      onAutoClose: () => {
        if (photo) void deletePhoto(photo);
      },
    });
  }

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <IconChip kind={entry.kind} icon={Icon} size="lg" />
        <div>
          <p className="text-sm text-muted-foreground">{meta.plural}</p>
          <p className="text-[15px] font-medium">
            {entry.timeLabel ? `${entry.timeLabel} · ` : ""}
            {fmtDate(dayKey(entry.at))}
          </p>
        </div>
      </div>

      {src.table === "memories" && src.row.photo_path && (
        <StorageImage path={src.row.photo_path} className="mb-4 aspect-[4/3] w-full rounded-3xl" />
      )}

      <div className="rounded-3xl bg-card px-4 shadow-card">
        {detailRows(entry, (id) => skills.find((s) => s.id === id)?.name)}
      </div>

      {(entry.notes || (src.table === "memories" && src.row.caption)) && (
        <div className="mt-4 rounded-3xl bg-card px-4 py-3 shadow-card">
          <p className="mb-1 text-sm text-muted-foreground">{src.table === "memories" ? "Caption" : "Notes"}</p>
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">
            {src.table === "memories" ? src.row.caption : entry.notes}
          </p>
        </div>
      )}

      <div className="mt-4 space-y-2 px-1 text-sm text-muted-foreground">
        <p className="flex items-center gap-2">
          <MemberAvatar members={members} memberId={entry.created_by} size="xs" />
          Logged by <span className="font-medium text-foreground">{name(entry.created_by)}</span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" /> {fmtTime(entry.created_at)}
          </span>
        </p>
        {edited && (
          <p className="flex items-center gap-2">
            <MemberAvatar members={members} memberId={entry.updated_by} size="xs" />
            Edited by <span className="font-medium text-foreground">{name(entry.updated_by)}</span>
            <span>{fmtDateTime(entry.updated_at)}</span>
          </p>
        )}
      </div>

      <div className="sticky bottom-0 -mx-5 mt-5 flex gap-2 bg-background px-5 pb-1 pt-3">
        <Button variant={confirming ? "danger" : "outline"} size="lg" className="flex-1" loading={busy} onClick={() => void remove()}>
          <Trash2 /> {confirming ? "Tap again to delete" : "Delete"}
        </Button>
        <Button variant="secondary" size="lg" className="flex-1" onClick={edit}>
          <Pencil /> Edit
        </Button>
      </div>
    </div>
  );
}
