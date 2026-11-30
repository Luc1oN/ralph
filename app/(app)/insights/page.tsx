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
import { dailyStats, pct, summarise, type DayStats, type PeriodSummary } from "@/lib/stats";
import { useRows } from "@/lib/store";
import { addDaysKey, fmtDate, fmtDayMonth, fmtDayShort, fmtDuration, fmtWeekday, todayKey } from "@/lib/time";
import { cn, plural } from "@/lib/utils";

// Chart colours validated for colour-vision deficiency, contrast and chroma (dataviz validator):
// toilet success/accident and overnight/nap pairs both pass all checks on the white card surface.
const C = {
  success: "#1a8a6e",
  accident: "#c4622f",
  night: "#3657b5",
  nap: "#6f8fdc",
  meal: "#9a775a",
  training: "#5e7563",
  weight: "#9a775a",
  grid: "#ece4d9",
  axis: "#8a7d70",
  surface: "#ffffff",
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
        napHours: +(d.napMinutes / 60).toFixed(1),
      })),
    [series, range],
  );
  const hasAny = current.toiletTotal + current.meals + current.trainingSessions > 0 || series.some((d) => d.sleepMinutes > 0);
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
            title="Sleep"
            subtitle={current.avgSleepMinutes ? `Averaging ${fmtDuration(current.avgSleepMinutes)} a day on days with sleep logged` : "No sleep logged"}
            legend={[
              { color: C.night, label: "Overnight" },
              { color: C.nap, label: "Naps" },
            ]}
            table={<DataTable rows={series} cols={[["Overnight", (d) => fmtDuration(d.nightMinutes)], ["Naps", (d) => fmtDuration(d.napMinutes)], ["Total", (d) => fmtDuration(d.sleepMinutes)]]} />}
            empty={!series.some((d) => d.sleepMinutes > 0)}
          >
            <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <Grid />
              <XAxis {...xAxisProps(range)} />
              <YAxis {...yAxisProps} unit="h" />
              <Tooltip cursor={{ fill: "rgb(54 87 181 / 0.06)" }} content={(p) => <Tip active={p.active} payload={p.payload as TipPayload} label={p.label} unit="h" />} />
              <Bar dataKey="nightHours" name="Overnight" stackId="s" fill={C.night} stroke={C.surface} strokeWidth={2} maxBarSize={barSize} />
              <Bar dataKey="napHours" name="Naps" stackId="s" fill={C.nap} stroke={C.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={barSize} />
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
          title="Weight"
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
            margin={{ top: 12, right: 12, left: -18, bottom: 0 }}
          >
            <Grid />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: C.axis, fontSize: 11 }} minTickGap={16} />
            <YAxis {...yAxisProps} unit="kg" domain={["dataMin - 0.5", "dataMax + 0.5"]} tickFormatter={(v: number) => v.toFixed(1)} />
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
      label: "Sleep per day",
      value: current.avgSleepMinutes ? fmtDuration(current.avgSleepMinutes) : "–",
      delta: delta(current.avgSleepMinutes, previous.avgSleepMinutes, (n) => fmtDuration(n)),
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
        <div className="max-h-72 overflow-y-auto">{table}</div>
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
    </Card>
  );
}

function DataTable({ rows, cols }: { rows: DayStats[]; cols: [string, (d: DayStats) => ReactNode][] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          <th className="pb-2 font-medium">Day</th>
          {cols.map(([h]) => (
            <th key={h} className="pb-2 text-right font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((d) => (
          <tr key={d.day} className="border-t border-border/60">
            <td className="py-2 text-muted-foreground">{fmtDayShort(d.day)}</td>
            {cols.map(([h, f]) => (
              <td key={h} className="py-2 text-right font-medium tabular">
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
