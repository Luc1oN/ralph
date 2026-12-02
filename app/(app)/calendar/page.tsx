"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, PageTitle, SectionHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { useLogSheet } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { ReminderRow, STATUS_MARK, STATUS_MARK_ON_PRIMARY } from "@/components/reminders";
import { defaultDue, monthGrid, occurrences, shiftMonth, type Occurrence, type ReminderStatus } from "@/lib/reminders";
import { useNow } from "@/lib/hooks";
import { useRows } from "@/lib/store";
import { fmtDayLong, fmtDayShort, fmtMonthYear, relativeDayLabel, todayKey } from "@/lib/time";
import { cn, plural } from "@/lib/utils";
import type { Reminder } from "@/lib/types";

// Calendar: every reminder by day (vet visits, worming, vaccinations…), past and future.
// Done ones stay on the day they were due, so this doubles as Ralph's appointment history.

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const LEGEND: [ReminderStatus, string][] = [
  ["upcoming", "Coming up"],
  ["done", "Done"],
  ["overdue", "Overdue"],
];
const DONE_PREVIEW = 8;

export default function CalendarPage() {
  const reminders = useRows("reminders");
  const now = useNow(60_000);
  const today = todayKey(now);
  const { open } = useLogSheet();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [showAllDone, setShowAllDone] = useState(false);

  const grid = useMemo(() => monthGrid(month), [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const o of occurrences(reminders, grid[0], grid[grid.length - 1], now)) {
      map.set(o.day, [...(map.get(o.day) ?? []), o]);
    }
    return map;
  }, [reminders, grid, now]);
  const dayItems = useMemo(() => occurrences(reminders, selected, selected, now), [reminders, selected, now]);
  const todo = useMemo(() => reminders.filter((r) => !r.completed_at), [reminders]);
  const done = useMemo(
    () => reminders.filter((r) => r.completed_at).sort((a, b) => b.due_at.localeCompare(a.due_at)),
    [reminders],
  );

  const edit = (r: Reminder) => open({ kind: "reminder", edit: r });
  const addOn = (day: string) => open({ kind: "reminder", due: defaultDue(day, today, now) });
  const pick = (day: string) => {
    setSelected(day);
    if (day.slice(0, 7) !== month) setMonth(day.slice(0, 7));
  };
  const relative = relativeDayLabel(selected, today);
  const dayTitle = ["Today", "Tomorrow", "Yesterday"].includes(relative) ? `${relative} · ${fmtDayShort(selected)}` : relative;
  const awayFromToday = month !== today.slice(0, 7) || selected !== today;

  return (
    <div>
      <PageTitle
        title="Calendar"
        subtitle={reminders.length ? `${todo.length} to do · ${done.length} done` : "Vet visits, worming, vaccinations"}
        action={
          <div className="flex items-center gap-2">
            <Button size="icon" aria-label="Add a reminder" onClick={() => addOn(selected)}>
              <Plus />
            </Button>
            <SettingsButton />
          </div>
        }
      />

      <div className="md:grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:items-start md:gap-6">
        {/* Month */}
        <Card className="p-3 md:p-4">
          <div className="mb-1 flex items-center justify-between gap-2 pl-2">
            <h2 className="font-display text-xl font-semibold" aria-live="polite">
              {fmtMonthYear(`${month}-01`)}
            </h2>
            <div className="flex items-center gap-1">
              {awayFromToday && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setMonth(today.slice(0, 7));
                    setSelected(today);
                  }}
                >
                  Today
                </Button>
              )}
              <Button size="icon-sm" variant="ghost" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
                <ChevronLeft />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
                <ChevronRight />
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-subtle-foreground" aria-hidden>
            {WEEKDAYS.map((d) => (
              <span key={d} className="py-1.5">
                {d.slice(0, 1)}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1">
            {grid.map((day) => {
              const items = byDay.get(day) ?? [];
              const inMonth = day.slice(0, 7) === month;
              const isSelected = day === selected;
              const isToday = day === today;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => pick(day)}
                  aria-pressed={isSelected}
                  aria-label={`${fmtDayLong(day)}${isToday ? ", today" : ""}${items.length ? `, ${plural(items.length, "reminder")}` : ""}`}
                  className={cn(
                    "press mx-auto flex h-12 w-full max-w-12 flex-col items-center justify-center gap-1 rounded-2xl text-[15px] tabular",
                    isSelected
                      ? "bg-primary font-semibold text-primary-foreground"
                      : isToday
                        ? "bg-primary-soft font-semibold text-primary-strong"
                        : inMonth
                          ? "text-foreground hover:bg-muted"
                          : "text-subtle-foreground hover:bg-muted",
                  )}
                >
                  <span className="leading-none">{Number(day.slice(8))}</span>
                  <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
                    {items.slice(0, 3).map((o) => (
                      <span key={o.key} className={(isSelected ? STATUS_MARK_ON_PRIMARY : STATUS_MARK)[o.status]} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-[12px] text-muted-foreground">
            {LEGEND.map(([status, label]) => (
              <span key={status} className="inline-flex items-center gap-1.5">
                <span className={cn("scale-125", STATUS_MARK[status])} aria-hidden />
                {label}
              </span>
            ))}
          </div>
        </Card>

        <div className="mt-6 space-y-6 md:mt-0">
          {/* Selected day */}
          <section>
            <SectionHeader
              title={dayTitle}
              action={
                <button type="button" onClick={() => addOn(selected)} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                  <Plus className="size-4" /> Add
                </button>
              }
            />
            <Card className="p-2">
              {dayItems.length ? (
                dayItems.map((o) => (
                  <ReminderRow
                    key={o.key}
                    reminder={o.reminder}
                    at={o.at}
                    projected={o.projected}
                    when="time"
                    now={now}
                    onOpen={() => edit(o.reminder)}
                  />
                ))
              ) : (
                <button
                  type="button"
                  onClick={() => addOn(selected)}
                  className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm text-muted-foreground hover:bg-muted/60"
                >
                  <CalendarDays className="size-5 shrink-0 text-subtle-foreground" />
                  Nothing on this day. Tap to add a reminder.
                </button>
              )}
            </Card>
          </section>

          {reminders.length === 0 ? (
            <Card>
              <EmptyState
                icon={CalendarDays}
                title="Nothing booked yet"
                action={
                  <Button onClick={() => addOn(selected)}>
                    <Plus /> Add a reminder
                  </Button>
                }
              >
                Add vet visits, worming and vaccinations. Add past ones too, so you have a record of what Ralph has had.
              </EmptyState>
            </Card>
          ) : (
            <>
              <section>
                <SectionHeader title="Still to do" />
                <Card className="p-2">
                  {todo.length ? (
                    todo.map((r) => <ReminderRow key={r.id} reminder={r} when="date" now={now} onOpen={() => edit(r)} />)
                  ) : (
                    <p className="px-3 py-3 text-sm text-muted-foreground">All done. Nothing waiting.</p>
                  )}
                </Card>
              </section>

              {done.length > 0 && (
                <section>
                  <SectionHeader
                    title="Done"
                    action={
                      done.length > DONE_PREVIEW ? (
                        <button type="button" onClick={() => setShowAllDone((v) => !v)} className="text-sm font-medium text-primary">
                          {showAllDone ? "Show fewer" : `Show all ${done.length}`}
                        </button>
                      ) : undefined
                    }
                  />
                  <Card className="p-2">
                    {(showAllDone ? done : done.slice(0, DONE_PREVIEW)).map((r) => (
                      <ReminderRow key={r.id} reminder={r} when="date" now={now} onOpen={() => edit(r)} />
                    ))}
                  </Card>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
