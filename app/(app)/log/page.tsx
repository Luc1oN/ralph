"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, CalendarDays, Loader2, NotebookPen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, PageTitle, SectionHeader } from "@/components/ui/card";
import { FilterChips } from "@/components/ui/chips";
import { EmptyState, IconChip } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { EntryRow, useFeed } from "@/components/log/entry-row";
import { useLogSheet, type LogRequest } from "@/components/log/log-sheet";
import { DayCalendar } from "@/components/day-calendar";
import { ReminderRow } from "@/components/reminders";
import { RemindersSheet } from "@/components/reminders-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { KIND_META, type LogKind } from "@/lib/domain";
import { useMembers, useNow } from "@/lib/hooks";
import { defaultDue, occurrences } from "@/lib/reminders";
import { summariseSleep, wakeText } from "@/lib/sleep";
import { ensureActivitiesFrom, useRows } from "@/lib/store";
import { dayEnd, dayStart, fmtDayShort, fmtDuration, relativeDayLabel, todayKey } from "@/lib/time";
import { plural } from "@/lib/utils";

// The Daily Log: a calendar on top (it used to be its own Calendar tab), then the chosen day's
// reminders and everything logged that day. Future days show just their reminders.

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
  const [allReminders, setAllReminders] = useState(false);
  const members = useMembers();
  const activities = useRows("activities");
  const reminders = useRows("reminders");
  const { open } = useLogSheet();
  const future = day > today;

  useEffect(() => {
    if (future) return;
    let live = true;
    setLoadingOlder(true);
    void ensureActivitiesFrom(day).finally(() => live && setLoadingOlder(false));
    return () => {
      live = false;
    };
  }, [day, future]);

  // Home's "All" reminders link: /log/?reminders
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("reminders")) return;
    params.delete("reminders");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    setAllReminders(true);
  }, []);

  const dayReminders = useMemo(() => occurrences(reminders, day, day, now), [reminders, day, now]);
  const addReminder = () => open({ kind: "reminder", due: defaultDue(day, today, now) });
  const relative = relativeDayLabel(day, today);
  const dayTitle = ["Today", "Tomorrow", "Yesterday"].includes(relative) ? `${relative} · ${fmtDayShort(day)}` : relative;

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
      <PageTitle
        title="Daily Log"
        subtitle="Entries and reminders"
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAllReminders(true)}>
              <Bell /> Reminders
            </Button>
            <SettingsButton />
          </div>
        }
      />

      <DayCalendar selected={day} onSelect={setDay} today={today} now={now} reminders={reminders} />

      <section className="mt-6">
        <SectionHeader
          title={dayTitle}
          action={
            <button type="button" onClick={addReminder} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
              <Plus className="size-4" /> Reminder
            </button>
          }
        />

        {/* The day's reminders. On past days and today they sit above the entries only when there are some. */}
        {dayReminders.length > 0 ? (
          <Card className="mb-4 p-2">
            {dayReminders.map((o) => (
              <ReminderRow
                key={o.key}
                reminder={o.reminder}
                at={o.at}
                projected={o.projected}
                when="time"
                now={now}
                onOpen={() => open({ kind: "reminder", edit: o.reminder })}
              />
            ))}
          </Card>
        ) : future ? (
          <Card className="p-2">
            <button
              type="button"
              onClick={addReminder}
              className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm text-muted-foreground hover:bg-muted/60"
            >
              <CalendarDays className="size-5 shrink-0 text-subtle-foreground" />
              Nothing booked on this day. Tap to add a reminder.
            </button>
          </Card>
        ) : null}

        {!future && (
          <>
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
          </>
        )}
      </section>
      {/* Room to scroll the last entry clear of the + button. */}
      <div aria-hidden className="h-20 md:hidden" />

      {/* Add button */}
      <button
        type="button"
        aria-label="Add an entry"
        onClick={() => setAdding(true)}
        className="press bottom-nav-offset fixed right-5 z-20 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-float md:bottom-8 md:right-8"
      >
        <Plus className="size-6" />
      </button>

      <Sheet open={adding} onOpenChange={setAdding} title="Add to the log">
        <div className="grid grid-cols-3 gap-3 pb-4">
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setTimeout(addReminder, 180);
            }}
            className="press order-last flex flex-col items-center gap-2 rounded-3xl bg-card px-2 py-4 shadow-card"
          >
            <span className="grid size-14 shrink-0 place-items-center rounded-[20px] bg-primary-soft text-primary [&_svg]:size-6">
              <Bell strokeWidth={1.8} />
            </span>
            <span className="text-[13px] font-semibold">Reminder</span>
          </button>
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

      <RemindersSheet open={allReminders} onOpenChange={setAllReminders} now={now} newDue={defaultDue(day, today, now)} />
    </div>
  );
}
