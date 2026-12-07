"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, NotebookPen, Plus } from "lucide-react";
import { Card, PageTitle } from "@/components/ui/card";
import { FilterChips } from "@/components/ui/chips";
import { EmptyState, IconChip } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { EntryRow, useFeed } from "@/components/log/entry-row";
import { useLogSheet, type LogRequest } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { KIND_META, type LogKind } from "@/lib/domain";
import { useMembers, useNow } from "@/lib/hooks";
import { summariseSleep, wakeText } from "@/lib/sleep";
import { ensureActivitiesFrom, useRows } from "@/lib/store";
import { addDaysKey, clampDay, dayEnd, dayStart, fmtDayLong, fmtDuration, relativeDayLabel, todayKey } from "@/lib/time";
import { plural } from "@/lib/utils";

type KindFilter = "all" | LogKind;

const KIND_FILTERS: { value: KindFilter; label: string; dot?: string }[] = [
  { value: "all", label: "Everything" },
  { value: "meal", label: "Meals", dot: "bg-meal" },
  { value: "toilet", label: "Toilet", dot: "bg-toilet" },
  { value: "sleep", label: "Sleep", dot: "bg-sleep" },
  { value: "activity", label: "Play", dot: "bg-activity" },
  { value: "training", label: "Training", dot: "bg-training" },
  { value: "memory", label: "Memories", dot: "bg-memory" },
  { value: "weight", label: "Weight", dot: "bg-weight" },
];

const ADD_KINDS: LogKind[] = ["meal", "toilet", "sleep", "activity", "training", "memory", "weight"];

export default function LogPage() {
  const now = useNow(60_000);
  const today = todayKey(now);
  const [day, setDay] = useState(today);
  const [kind, setKind] = useState<KindFilter>("all");
  const [member, setMember] = useState<string>("all");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [adding, setAdding] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const members = useMembers();
  const activities = useRows("activities");
  const { open } = useLogSheet();

  useEffect(() => {
    let live = true;
    setLoadingOlder(true);
    void ensureActivitiesFrom(day).finally(() => live && setLoadingOlder(false));
    return () => {
      live = false;
    };
  }, [day]);

  const filter = useMemo(
    () => ({
      kinds: kind === "all" ? undefined : [kind],
      from: dayStart(day).getTime(),
      to: dayEnd(day).getTime(),
      member: member === "all" ? undefined : member,
    }),
    [kind, day, member],
  );
  const { entries } = useFeed(filter);

  // Sleep in the summary follows the night rule (lib/sleep.ts): this evening's night, whenever he
  // woke, plus naps that started today. The entries below stay in time order.
  const sleepToday = useMemo(() => {
    if ((kind !== "all" && kind !== "sleep") || member !== "all") return null;
    const s = summariseSleep(activities, now);
    return { night: s.nights.get(day), nap: s.naps.get(day) };
  }, [activities, now, day, kind, member]);

  const summary = useMemo(() => {
    const count = (k: LogKind) => entries.filter((e) => e.kind === k).length;
    const accidents = entries.filter((e) => e.flag === "accident").length;
    const night = sleepToday?.night;
    const nap = sleepToday?.nap;
    const parts = [
      count("meal") && plural(count("meal"), "meal"),
      count("toilet") && `${count("toilet")} toilet${accidents ? ` (${plural(accidents, "accident")})` : ""}`,
      night && `night ${fmtDuration(night.asleepMinutes)}${night.ongoing ? " so far" : ""}, ${wakeText(night.wakeUps.length)}`,
      nap && nap.minutes >= 1 && `${fmtDuration(nap.minutes)} of naps`,
      count("training") && plural(count("training"), "training session"),
    ].filter(Boolean);
    const text = parts.join(" · ");
    return text && text[0].toUpperCase() + text.slice(1);
  }, [entries, sleepToday]);

  const memberOptions = useMemo(
    () => [
      { value: "all", label: "Everyone" },
      ...members.map((m, i) => ({ value: m.id, label: m.display_name, dot: ["bg-member-1", "bg-member-2", "bg-member-3"][i % 3] })),
    ],
    [members],
  );

  return (
    <div>
      <PageTitle title="Daily Log" subtitle="Everything, as it happens" action={<SettingsButton />} />

      {/* Date navigator */}
      <div className="mb-4 flex items-center justify-between gap-2 rounded-3xl bg-card p-2 shadow-card">
        <button
          type="button"
          aria-label="Previous day"
          onClick={() => setDay(addDaysKey(day, -1))}
          className="press grid size-11 place-items-center rounded-2xl hover:bg-muted"
        >
          <ChevronLeft className="size-5" />
        </button>
        <button
          type="button"
          onClick={() => {
            const el = dateRef.current;
            if (el && "showPicker" in el) {
              try {
                el.showPicker();
                return;
              } catch {
                /* fall through */
              }
            }
            el?.focus();
          }}
          className="relative flex flex-1 flex-col items-center"
        >
          <span className="font-display text-lg font-semibold">{relativeDayLabel(day, today)}</span>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" /> {fmtDayLong(day)}
          </span>
          <input
            ref={dateRef}
            type="date"
            className="pointer-events-none absolute inset-0 opacity-0"
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(clampDay(e.target.value, today))}
            tabIndex={-1}
          />
        </button>
        <button
          type="button"
          aria-label="Next day"
          disabled={day >= today}
          onClick={() => setDay(addDaysKey(day, 1))}
          className="press grid size-11 place-items-center rounded-2xl hover:bg-muted disabled:opacity-30"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>

      <FilterChips options={KIND_FILTERS} value={kind} onChange={setKind} className="mb-2" />
      {members.length > 1 && <FilterChips options={memberOptions} value={member} onChange={setMember} className="mb-4" />}

      {summary && <p className="mb-3 px-1 text-sm text-muted-foreground">{summary}</p>}

      <Card className="p-2">
        {loadingOlder && !entries.length ? (
          <div className="flex justify-center py-12">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : entries.length ? (
          entries.map((e) => <EntryRow key={e.key} entry={e} members={members} />)
        ) : (
          <EmptyState icon={NotebookPen} title={day === today ? "Nothing logged yet today" : "Nothing logged"}>
            {kind !== "all" || member !== "all" ? "Try clearing the filters." : "Tap + to add the first entry."}
          </EmptyState>
        )}
      </Card>
      {/* Room to scroll the last entry clear of the + button. */}
      <div aria-hidden className="h-20 md:hidden" />

      {/* Add button */}
      <button
        type="button"
        aria-label="Add an entry"
        onClick={() => setAdding(true)}
        className="press bottom-nav-offset fixed right-5 z-20 grid size-14 place-items-center rounded-full bg-primary text-white shadow-float md:bottom-8 md:right-8"
      >
        <Plus className="size-6" />
      </button>

      <Sheet open={adding} onOpenChange={setAdding} title="Add to the log">
        <div className="grid grid-cols-3 gap-3 pb-4">
          {ADD_KINDS.map((k) => {
            const Icon = KIND_META[k].icon;
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setAdding(false);
                  setTimeout(() => open({ kind: k } as LogRequest), 180);
                }}
                className="press flex flex-col items-center gap-2 rounded-3xl bg-card px-2 py-4 shadow-card"
              >
                <IconChip kind={k} icon={Icon} size="lg" />
                <span className="text-[13px] font-semibold">{KIND_META[k].label}</span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}
