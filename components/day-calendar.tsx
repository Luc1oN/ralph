"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { STATUS_MARK, STATUS_MARK_ON_PRIMARY } from "@/components/reminders";
import { monthGrid, occurrences, shiftMonth, weekGrid, type Occurrence, type ReminderStatus } from "@/lib/reminders";
import { addDaysKey, fmtDayLong, fmtMonthYear } from "@/lib/time";
import { cn, plural } from "@/lib/utils";
import type { Reminder } from "@/lib/types";

// The calendar at the top of the Daily Log: one week by default (so the day's entries stay near the
// top), opening out to the whole month. Marks show reminders (vet visits, worming…) on each day.

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const LEGEND: [ReminderStatus, string][] = [
  ["upcoming", "Coming up"],
  ["done", "Done"],
  ["overdue", "Overdue"],
];

export function DayCalendar({
  selected,
  onSelect,
  today,
  now,
  reminders,
}: {
  selected: string;
  onSelect: (day: string) => void;
  today: string;
  now: Date;
  reminders: Reminder[];
}) {
  const [expanded, setExpanded] = useState(false);
  // A day in the week or month on show. Follows the selected day when it moves out of view.
  const [anchor, setAnchor] = useState(selected);
  const grid = useMemo(() => (expanded ? monthGrid(anchor.slice(0, 7)) : weekGrid(anchor)), [expanded, anchor]);
  useEffect(() => {
    if (!grid.includes(selected)) setAnchor(selected);
    // Only when the selection changes; moving the view with the arrows mustn't snap it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const byDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const o of occurrences(reminders, grid[0], grid[grid.length - 1], now)) {
      map.set(o.day, [...(map.get(o.day) ?? []), o]);
    }
    return map;
  }, [reminders, grid, now]);

  const month = anchor.slice(0, 7);
  const step = (n: number) => setAnchor(expanded ? `${shiftMonth(month, n)}-01` : addDaysKey(anchor, 7 * n));
  const awayFromToday = selected !== today || !grid.includes(today);

  return (
    <Card className="p-3 md:p-4">
      {/* Sized so the longest month ("September 2026") stays on one line with every button showing. */}
      <div className="mb-1 flex items-center justify-between gap-1 pl-2">
        <h2 className="whitespace-nowrap font-display text-lg font-semibold" aria-live="polite">
          {fmtMonthYear(`${month}-01`)}
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {awayFromToday && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-[13px]"
              onClick={() => {
                setAnchor(today);
                onSelect(today);
              }}
            >
              Today
            </Button>
          )}
          <Button size="icon-sm" variant="ghost" className="size-8" aria-label={expanded ? "Previous month" : "Previous week"} onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
          <Button size="icon-sm" variant="ghost" className="size-8" aria-label={expanded ? "Next month" : "Next week"} onClick={() => step(1)}>
            <ChevronRight />
          </Button>
          <Button
            size="icon-sm"
            variant="secondary"
            className="size-8"
            aria-label={expanded ? "Show one week" : "Show the whole month"}
            aria-expanded={expanded}
            onClick={() => {
              if (expanded) setAnchor(grid.includes(selected) && selected.slice(0, 7) === month ? selected : anchor);
              setExpanded((v) => !v);
            }}
          >
            {expanded ? <ChevronUp /> : <ChevronDown />}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" aria-hidden>
        {WEEKDAYS.map((d) => (
          <span key={d} className="py-1.5">
            {d.slice(0, 1)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {grid.map((day) => {
          const items = byDay.get(day) ?? [];
          const inMonth = !expanded || day.slice(0, 7) === month;
          const isSelected = day === selected;
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              onClick={() => onSelect(day)}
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

      {expanded && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-[12px] text-muted-foreground">
          {LEGEND.map(([status, label]) => (
            <span key={status} className="inline-flex items-center gap-1.5">
              <span className={cn("scale-125", STATUS_MARK[status])} aria-hidden />
              {label}
            </span>
          ))}
        </div>
      )}
    </Card>
  );
}
