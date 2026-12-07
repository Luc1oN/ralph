"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type ChipOption<T extends string | number> = { value: T; label: React.ReactNode; icon?: React.ReactNode };

/** Large, thumb-friendly single choice. Tap the selected chip again to clear (if allowEmpty). */
export function ChoiceChips<T extends string | number>({
  options,
  value,
  onChange,
  allowEmpty = false,
  columns,
  size = "md",
  className,
  name,
}: {
  options: ChipOption<T>[];
  value: T | undefined | null;
  onChange: (value: T | undefined) => void;
  allowEmpty?: boolean;
  columns?: 2 | 3 | 4 | 7;
  size?: "sm" | "md";
  className?: string;
  name?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className={cn(
        columns ? "grid gap-2" : "flex flex-wrap gap-2",
        columns === 2 && "grid-cols-2",
        columns === 3 && "grid-cols-3",
        columns === 4 && "grid-cols-4",
        columns === 7 && "grid-cols-7 gap-1.5",
        className,
      )}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(selected && allowEmpty ? undefined : o.value)}
            className={cn(
              "press inline-flex items-center justify-center gap-1.5 rounded-2xl border text-center font-medium",
              size === "md" ? "min-h-12 px-4 text-[15px]" : "min-h-10 px-3.5 text-sm",
              columns === 7 && "px-0",
              selected
                ? "border-primary bg-primary text-primary-foreground shadow-[0_6px_14px_-8px_rgb(154_119_90/0.9)]"
                : "border-border bg-card text-foreground hover:border-secondary",
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Multi-option filter chips (horizontal scroll on phones). */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { value: T; label: string; dot?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0", className)}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={selected}
            className={cn(
              "press inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium",
              selected ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground",
            )}
          >
            {o.dot && <span className={cn("size-2 rounded-full", o.dot)} />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** iOS-style segmented control. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("grid auto-cols-fr grid-flow-col rounded-2xl bg-background-deep p-1", className)} role="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-9 rounded-xl px-3 text-sm font-medium transition-all",
              selected ? "bg-card text-foreground shadow-[0_2px_8px_-2px_rgb(73_62_51/0.18)]" : "text-muted-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A yes / no / unknown switch row. */
export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  tone = "sage",
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Colour when on: sage for good things, clay for things that went wrong (an accident). */
  tone?: "sage" | "clay";
}) {
  const on = tone === "clay" ? { track: "bg-clay", tick: "text-clay" } : { track: "bg-sage", tick: "text-sage" };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="press flex w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card px-4 py-3 text-left"
    >
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
      <span
        className={cn(
          "relative h-7 w-12 shrink-0 rounded-full transition-colors",
          checked ? on.track : "bg-border",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 grid size-6 place-items-center rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[22px]" : "translate-x-0.5",
          )}
        >
          {checked && <Check className={cn("size-3.5", on.tick)} />}
        </span>
      </span>
    </button>
  );
}

/** Number stepper with quick presets. */
export function Stepper({
  value,
  onChange,
  step = 5,
  min = 0,
  max = 2000,
  unit,
  presets,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  presets?: number[];
}) {
  const v = value ?? 0;
  const set = (n: number) => onChange(Math.min(max, Math.max(min, n)));
  return (
    <div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="press grid size-12 shrink-0 place-items-center rounded-2xl border border-border bg-card text-xl"
          onClick={() => set(v - step)}
          aria-label="Less"
        >
          −
        </button>
        <label className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-input bg-card focus-within:border-primary">
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            className="w-20 bg-transparent text-center text-xl font-semibold tabular outline-none"
            value={value ?? ""}
            placeholder="–"
            onChange={(e) => {
              const n = parseInt(e.target.value.replace(/[^0-9]/g, ""), 10);
              onChange(Number.isFinite(n) ? Math.min(max, n) : undefined);
            }}
          />
          {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
        </label>
        <button
          type="button"
          className="press grid size-12 shrink-0 place-items-center rounded-2xl border border-border bg-card text-xl"
          onClick={() => set(v + step)}
          aria-label="More"
        >
          +
        </button>
      </div>
      {presets && (
        <div className="mt-2 flex flex-wrap gap-2">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onChange(p)}
              className={cn(
                "press h-8 rounded-full border px-3 text-sm tabular",
                value === p ? "border-primary bg-primary-soft text-primary-strong" : "border-border bg-card text-muted-foreground",
              )}
            >
              {p}
              {unit ? ` ${unit}` : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
