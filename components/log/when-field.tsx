"use client";

import { useMemo, useState } from "react";
import { CalendarClock } from "lucide-react";
import { cn } from "@/lib/utils";
import { clampDay, dayKey, fmtTime, fromInputValue, relativeDayLabel, toInputValue } from "@/lib/time";

const OFFSETS = [
  { label: "Now", mins: 0 },
  { label: "5m ago", mins: 5 },
  { label: "15m ago", mins: 15 },
  { label: "30m ago", mins: 30 },
  { label: "1h ago", mins: 60 },
];

const FUTURE_SLACK_MIN = 5;

/** Time picker tuned for logging: one tap for "now" or a recent offset, or pick exactly. */
export function WhenField({
  value,
  onChange,
  label = "When",
  quick = true,
  future = false,
}: {
  value: string;
  onChange: (iso: string) => void;
  label?: string;
  quick?: boolean;
  /** Allow any future time (reminders). Logged entries can't be in the future. */
  future?: boolean;
}) {
  const [custom, setCustom] = useState(!quick);
  const [wasFuture, setWasFuture] = useState(false);
  const [baseNow] = useState(() => Date.now());
  const selectedOffset = useMemo(() => {
    const diff = Math.round((baseNow - new Date(value).getTime()) / 60_000);
    return OFFSETS.find((o) => o.mins === diff)?.mins;
  }, [value, baseNow]);
  const display = `${relativeDayLabel(dayKey(value))} · ${fmtTime(value)}`;

  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        <span className="text-[13px] font-medium tabular text-foreground">{display}</span>
      </div>
      {quick && (
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
          {OFFSETS.map((o) => (
            <button
              key={o.mins}
              type="button"
              onClick={() => {
                setCustom(false);
                setWasFuture(false);
                onChange(new Date(baseNow - o.mins * 60_000).toISOString());
              }}
              className={cn(
                "press h-10 shrink-0 rounded-full border px-4 text-sm font-medium",
                !custom && selectedOffset === o.mins
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground",
              )}
            >
              {o.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setCustom(true)}
            className={cn(
              "press inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium",
              custom || selectedOffset === undefined
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground",
            )}
          >
            <CalendarClock className="size-4" /> Pick
          </button>
        </div>
      )}
      {(custom || selectedOffset === undefined || !quick) && (
        <input
          type="datetime-local"
          className="mt-2 h-12 w-full rounded-2xl border border-input bg-card px-4 text-[16px] tabular focus:border-primary focus:outline-none"
          value={toInputValue(value)}
          max={future ? undefined : toInputValue(new Date())}
          onChange={(e) => {
            if (!e.target.value) return;
            const picked = fromInputValue(e.target.value);
            // iPhone's picker ignores max, so catch a future time here. A few minutes' slack covers clocks being out.
            const late = !future && new Date(picked).getTime() > Date.now() + FUTURE_SLACK_MIN * 60_000;
            setWasFuture(late);
            onChange(late ? new Date().toISOString() : picked);
          }}
        />
      )}
      {wasFuture && <p className="mt-1.5 text-xs text-clay">That time hasn&apos;t happened yet, so it&apos;s set to now.</p>}
    </div>
  );
}

export function DateField({
  value,
  onChange,
  label,
  max,
}: {
  value: string;
  onChange: (day: string) => void;
  label: string;
  max?: string;
}) {
  return (
    <div className="mb-5">
      <span className="mb-2 block text-[13px] font-medium text-muted-foreground">{label}</span>
      <input
        type="date"
        className="h-12 w-full rounded-2xl border border-input bg-card px-4 text-[16px] tabular focus:border-primary focus:outline-none"
        value={value}
        max={max}
        onChange={(e) => onChange(max ? clampDay(e.target.value, max) : e.target.value)}
      />
    </div>
  );
}
