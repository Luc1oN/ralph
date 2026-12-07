"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartColumn, Plus, Table2 } from "lucide-react";
import { Card, PageTitle } from "@/components/ui/card";
import { Segmented } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/misc";
import { useLogSheet } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { weightLabel } from "@/lib/domain";
import { useNow } from "@/lib/hooks";
import { wakeText, type Night } from "@/lib/sleep";
import { dailyStats, kgTick, pct, summarise, weightScale, type DayStats, type PeriodSummary } from "@/lib/stats";
import { useRows } from "@/lib/store";
import { addDaysKey, fmtDate, fmtDayMonth, fmtDayShort, fmtDuration, fmtTime, fmtWeekday, todayKey } from "@/lib/time";
import { cn, plural } from "@/lib/utils";

// Chart colours validated for colour-vision deficiency, contrast and chroma (dataviz validator):
// the toilet success/accident pair passes all checks on the white card surface. Night sleep is a
// single series (naps are listed under it), so it needs no legend. They are theme variables
// (app/globals.css) so night mode gets its own lighter steps, each above 6:1 on the dark card.
const C = {
  success: "var(--chart-success)",
  accident: "var(--chart-accident)",
  night: "var(--chart-night)",
  meal: "var(--meal)",
  training: "var(--training)",
  weight: "var(--meal)",
  grid: "var(--chart-grid)",
  axis: "var(--chart-axis)",
  surface: "var(--chart-surface)",
};

type Range = "week" | "month";

export default function InsightsPage() {
  const [range, setRange] = useState<Range>("week");
  const now = useNow(5 * 60_000);
  const today = todayKey(now);
  const activities = useRows("activities");
  const sessions = useRows("training_sessions");
  const weights = useRows("weight_records");
  const { open } = useLogSheet();
  const days = range === "week" ? 7 : 30;

  const series = useMemo(
    () => dailyStats(addDaysKey(today, -(days - 1)), today, activities, sessions, now),
    [today, days, activities, sessions, now],
  );
  const current = summarise(series);
  const previous = useMemo(
    () => summarise(dailyStats(addDaysKey(today, -(2 * days - 1)), addDaysKey(today, -days), activities, sessions, now)),
    [today, days, activities, sessions, now],
  );
  const rows = useMemo(
    () =>
      series.map((d) => ({
        ...d,
        label: range === "week" ? fmtWeekday(d.day) : fmtDayMonth(d.day),
        nightHours: +(d.nightMinutes / 60).toFixed(1),
      })),
    [series, range],
  );
  const hasAny = current.toiletTotal + current.meals + current.trainingSessions > 0 || series.some((d) => d.night || d.naps);
  const barSize = range === "week" ? 18 : 7;

  return (
    <div>
      <PageTitle title="Insights" subtitle="Patterns from your logs" action={<SettingsButton />} />
      <Segmented
        className="mb-6"
        value={range}
        onChange={setRange}
        options={[
          { value: "week", label: "Last 7 days" },
          { value: "month", label: "Last 30 days" },
        ]}
      />

      {!hasAny ? (
        <Card>
          <EmptyState icon={ChartColumn} title="Insights grow from your logs">
            Once you&apos;ve logged a few meals, toilet trips and sleeps, his patterns will appear here — calculated from
            your real entries only.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-5">
          <Headlines current={current} previous={previous} />

          <ChartCard
            title="Toilet trips"
            subtitle={current.toiletTotal ? `${plural(current.toiletTotal, "trip")} · ${pct(current.successRate)} successful` : "No toilet trips logged"}
            legend={[
              { color: C.success, label: "Success" },
              { color: C.accident, label: "Accident" },
            ]}
            table={<DataTable rows={series} cols={[["Successes", (d) => d.successes], ["Accidents", (d) => d.accidents], ["Indoor accidents", (d) => d.indoorAccidents]]} />}
            empty={!current.toiletTotal}
          >
            <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <Grid />
              <XAxis {...xAxisProps(range)} />
              <YAxis allowDecimals={false} {...yAxisProps} />
              <Tooltip cursor={{ fill: "rgb(154 119 90 / 0.08)" }} content={(p) => <Tip active={p.active} payload={p.payload as TipPayload} label={p.label} unit="" />} />
              <Bar dataKey="successes" name="Success" stackId="t" fill={C.success} stroke={C.surface} strokeWidth={2} maxBarSize={barSize} />
              <Bar dataKey="accidents" name="Accident" stackId="t" fill={C.accident} stroke={C.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={barSize} />
            </BarChart>
          </ChartCard>

          <ChartCard
            title="Night sleep"
            subtitle={
              current.avgNightMinutes != null
                ? `Averaging ${fmtDuration(current.avgNightMinutes)} a night · ${wakeUpsText(current.avgWakeUps ?? 0)}`
                : series.some((d) => d.night)
                  ? "First night in progress"
                  : "No nights logged"
            }
            table={
              <DataTable
                rows={series}
                first="Night of"
                compact
                cols={[
                  ["Asleep", (d) => (d.night ? `${fmtDuration(d.nightMinutes)}${d.night.ongoing ? "…" : ""}` : "–")],
                  ["Woke", (d) => (d.night ? d.nightWakeUps : "–")],
                  ["Bed–up", (d) => (d.night ? <span className="text-[12px]">{fmtTime(d.night.bedtime)}–{d.night.up ? fmtTime(d.night.up) : "…"}</span> : "–")],
                  ["Naps", (d) => (d.naps ? fmtDuration(d.napMinutes) : "–")],
                ]}
              />
            }
            empty={!series.some((d) => d.night)}
            emptyText="Start a sleep when he goes down for the night and tap Wake up in the morning."
            footer={
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                Each bar is one night, from bedtime to getting up, shown on the evening it started.{" "}
                {current.napDays
                  ? `Naps: ${fmtDuration(current.napMinutes)} logged on ${plural(current.napDays, "day")}. Only logged naps count, so that's a minimum.`
                  : "No naps logged in this period."}
              </p>
            }
          >
            <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <Grid />
              <XAxis {...xAxisProps(range)} />
              <YAxis {...yAxisProps} unit="h" />
              <Tooltip cursor={{ fill: "rgb(54 87 181 / 0.06)" }} content={(p) => <NightTip active={p.active} payload={p.payload as TipPayload} />} />
              <Bar dataKey="nightHours" name="Asleep" fill={C.night} radius={[4, 4, 0, 0]} maxBarSize={barSize} />
            </BarChart>
          </ChartCard>

          <div className="grid gap-5 md:grid-cols-2">
            <ChartCard
              title="Meals"
              subtitle={current.mealsPerDay ? `${current.mealsPerDay.toFixed(1)} a day on average` : "No meals logged"}
              table={<DataTable rows={series} cols={[["Meals", (d) => d.meals], ["Grams", (d) => d.grams || "–"]]} />}
              empty={!current.meals}
              height={180}
            >
              <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <Grid />
                <XAxis {...xAxisProps(range)} />
                <YAxis allowDecimals={false} {...yAxisProps} />
                <Tooltip cursor={{ fill: "rgb(154 119 90 / 0.08)" }} content={(p) => <Tip active={p.active} payload={p.payload as TipPayload} label={p.label} unit="" />} />
                <Bar dataKey="meals" name="Meals" fill={C.meal} radius={[4, 4, 0, 0]} maxBarSize={barSize} />
              </BarChart>
            </ChartCard>

            <ChartCard
              title="Training"
              subtitle={current.trainingSessions ? `${plural(current.trainingSessions, "session")} · ${fmtDuration(current.trainingMinutes)}` : "No sessions logged"}
              table={<DataTable rows={series} cols={[["Sessions", (d) => d.trainingSessions], ["Minutes", (d) => d.trainingMinutes]]} />}
              empty={!current.trainingSessions}
              height={180}
            >
              <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <Grid />
                <XAxis {...xAxisProps(range)} />
                <YAxis allowDecimals={false} {...yAxisProps} />
                <Tooltip cursor={{ fill: "rgb(94 117 99 / 0.08)" }} content={(p) => <Tip active={p.active} payload={p.payload as TipPayload} label={p.label} unit="" />} />
                <Bar dataKey="trainingSessions" name="Sessions" fill={C.training} radius={[4, 4, 0, 0]} maxBarSize={barSize} />
              </BarChart>
            </ChartCard>
          </div>
        </div>
      )}

      <div className="mt-5">
        <ChartCard
          title="Weight (kg)"
          subtitle={weights.length ? `${weightLabel(weights.at(-1)!.weight_kg)} on ${fmtDate(weights.at(-1)!.measured_on)}` : "No weigh-ins yet"}
          action={
            <button type="button" onClick={() => open({ kind: "weight" })} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
              <Plus className="size-4" /> Log
            </button>
          }
          table={
            <table className="w-full text-sm">
              <tbody>
                {[...weights].reverse().map((w) => (
                  <tr key={w.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2 text-muted-foreground">{fmtDate(w.measured_on)}</td>
                    <td className="py-2 text-right font-medium tabular">{weightLabel(w.weight_kg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
          empty={weights.length === 0}
          emptyText="Weigh him every week or two to see his growth curve."
        >
          <LineChart
            data={weights.map((w) => ({ label: fmtDayMonth(w.measured_on), kg: Number(w.weight_kg) }))}
            margin={{ top: 12, right: 12, left: -8, bottom: 0 }}
          >
            <Grid />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: C.axis, fontSize: 11 }} minTickGap={16} padding={{ left: 14, right: 14 }} />
            <YAxis {...yAxisProps} {...weightScale(weights.map((w) => Number(w.weight_kg)))} tickFormatter={(v: number) => kgTick(v)} />
            <Tooltip cursor={{ stroke: C.grid, strokeWidth: 1 }} content={(p) => <Tip active={p.active} payload={p.payload as TipPayload} label={p.label} unit=" kg" />} />
            <Line type="monotone" dataKey="kg" name="Weight" stroke={C.weight} strokeWidth={2} dot={{ r: 4, fill: C.weight, stroke: C.surface, strokeWidth: 2 }} activeDot={{ r: 6 }} />
          </LineChart>
        </ChartCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Headlines({ current, previous }: { current: PeriodSummary; previous: PeriodSummary }) {
  const delta = (a: number | null, b: number | null, fmt: (n: number) => string, betterUp = true) => {
    if (a == null || b == null || !previous.days) return null;
    const d = a - b;
    if (Math.abs(d) < 1e-9) return { text: "same as before", good: null as boolean | null };
    return { text: `${d > 0 ? "▲" : "▼"} ${fmt(Math.abs(d))} vs previous`, good: betterUp ? d > 0 : d < 0 };
  };
  const tiles: { label: string; value: string; delta: ReturnType<typeof delta> }[] = [
    {
      label: "Toilet success",
      value: pct(current.successRate),
      delta: delta(current.successRate, previous.toiletTotal ? previous.successRate : null, (n) => `${Math.round(n * 100)} pts`),
    },
    {
      label: "Accidents",
      value: String(current.accidents),
      delta: delta(current.accidents, previous.toiletTotal ? previous.accidents : null, (n) => String(n), false),
    },
    {
      label: "Night sleep",
      value: current.avgNightMinutes != null ? fmtDuration(current.avgNightMinutes) : "–",
      delta: delta(current.avgNightMinutes, previous.avgNightMinutes, (n) => fmtDuration(n)),
    },
    {
      label: "Training",
      value: `${current.trainingSessions}`,
      delta: delta(current.trainingSessions, previous.trainingSessions || null, (n) => `${n} sessions`),
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {tiles.map((t) => (
        <Card key={t.label} className="p-4">
          <p className="text-[13px] text-muted-foreground">{t.label}</p>
          <p className="mt-1 font-display text-[28px] font-semibold leading-tight tabular">{t.value}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t.delta ? (
              <span className={cn(t.delta.good === true && "text-training", t.delta.good === false && "text-clay")}>{t.delta.text}</span>
            ) : (
              "Not enough history yet"
            )}
          </p>
        </Card>
      ))}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  legend,
  action,
  table,
  empty,
  emptyText,
  height = 220,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  legend?: { color: string; label: string }[];
  action?: ReactNode;
  table: ReactNode;
  empty?: boolean;
  emptyText?: string;
  height?: number;
  footer?: ReactNode;
  children: React.ReactElement;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[16px] font-semibold">{title}</p>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {action}
          {!empty && (
            <button
              type="button"
              onClick={() => setAsTable(!asTable)}
              aria-pressed={asTable}
              aria-label={asTable ? "Show chart" : "Show as table"}
              className={cn("grid size-8 place-items-center rounded-full", asTable ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted")}
            >
              {asTable ? <ChartColumn className="size-4" /> : <Table2 className="size-4" />}
            </button>
          )}
        </div>
      </div>
      {empty ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{emptyText ?? "Nothing logged in this period yet."}</p>
      ) : asTable ? (
        <div className="max-h-72 overflow-auto">{table}</div>
      ) : (
        <>
          {legend && (
            <div className="mb-2 flex flex-wrap gap-4">
              {legend.map((l) => (
                <span key={l.label} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-2.5 rounded-[3px]" style={{ background: l.color }} />
                  {l.label}
                </span>
              ))}
            </div>
          )}
          <div style={{ height }} className="-mx-1">
            <ResponsiveContainer width="100%" height="100%">
              {children}
            </ResponsiveContainer>
          </div>
        </>
      )}
      {!empty && footer}
    </Card>
  );
}

function DataTable({
  rows,
  cols,
  first = "Day",
  compact = false,
}: {
  rows: DayStats[];
  cols: [string, (d: DayStats) => ReactNode][];
  first?: string;
  /** Many columns: short day labels, no wrapping (fits a phone). */
  compact?: boolean;
}) {
  const cell = compact ? "whitespace-nowrap pl-1.5" : "";
  return (
    <table className={cn("w-full", compact ? "text-[13px]" : "text-sm")}>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className={cn("pb-2 font-medium", compact && "whitespace-nowrap")}>{first}</th>
          {cols.map(([h]) => (
            <th key={h} className={cn("pb-2 text-right font-medium", cell)}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((d) => (
          <tr key={d.day} className="border-t border-border/60">
            <td className={cn("py-2 text-muted-foreground", compact && "whitespace-nowrap")}>
              {compact ? `${fmtWeekday(d.day)} ${Number(d.day.slice(8))}` : fmtDayShort(d.day)}
            </td>
            {cols.map(([h, f]) => (
              <td key={h} className={cn("py-2 text-right font-medium tabular", cell)}>
                {f(d)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Grid() {
  return <CartesianGrid vertical={false} stroke={C.grid} strokeDasharray="3 4" />;
}

const yAxisProps = {
  tickLine: false,
  axisLine: false,
  tick: { fill: C.axis, fontSize: 11 },
  width: 48,
} as const;

function xAxisProps(range: Range) {
  return {
    dataKey: "label",
    tickLine: false,
    axisLine: false,
    tick: { fill: C.axis, fontSize: 11 },
    interval: range === "week" ? 0 : ("preserveStartEnd" as const),
    minTickGap: 12,
  };
}

type TipPayload = readonly { dataKey?: unknown; name?: unknown; value?: unknown; color?: string; payload?: unknown }[];

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: TipPayload; label?: unknown; unit: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-2xl border border-border bg-card px-3 py-2 text-xs shadow-float">
      <p className="mb-1 font-semibold text-foreground">{String(label ?? "")}</p>
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="flex items-center gap-2 text-muted-foreground">
          <span className="size-2 rounded-[2px]" style={{ background: p.color ?? (p.payload as { fill?: string })?.fill }} />
          {String(p.name)}: <span className="font-medium tabular text-foreground">{String(p.value)}{unit}</span>
        </p>
      ))}
    </div>
  );
}

/** "slept through every night", "1.3 wake-ups a night". */
function wakeUpsText(avg: number): string {
  if (avg === 0) return "slept through every night";
  const n = Math.round(avg * 10) / 10;
  return `${n} ${n === 1 ? "wake-up" : "wake-ups"} a night`;
}

function NightTip({ active, payload }: { active?: boolean; payload?: TipPayload }) {
  const row = payload?.[0]?.payload as (DayStats & { day: string }) | undefined;
  if (!active || !row) return null;
  const night: Night | null = row.night;
  return (
    <div className="max-w-56 rounded-2xl border border-border bg-card px-3 py-2 text-xs shadow-float">
      <p className="mb-1 font-semibold text-foreground">{fmtDayShort(row.day)} night</p>
      {night ? (
        <>
          <p className="text-muted-foreground">
            Asleep <span className="font-medium tabular text-foreground">{fmtDuration(night.asleepMinutes)}</span>
            {night.ongoing ? " so far" : ""}
          </p>
          <p className="text-muted-foreground">
            {fmtTime(night.bedtime)} → {night.up ? fmtTime(night.up) : "still asleep"} · {wakeText(night.wakeUps.length)}
          </p>
          {night.wakeUps.length > 0 && (
            <p className="mt-1 text-muted-foreground">
              {night.wakeUps
                .map((w) => `${fmtTime(w.at)}${w.minutes != null ? ` for ${fmtDuration(w.minutes)}` : ""}${w.toilet ? " (toilet)" : ""}`)
                .join(", ")}
            </p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">No night logged</p>
      )}
    </div>
  );
}
