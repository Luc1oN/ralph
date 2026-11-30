"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Bell, Camera, Check, ChevronRight, Droplets, Moon, Plus, Sun, Utensils } from "lucide-react";
import { toast } from "sonner";
import { Card, SectionHeader } from "@/components/ui/card";
import { EmptyState, IconChip, ProgressRing } from "@/components/ui/misc";
import { StorageImage } from "@/components/storage-image";
import { EntryRow, useFeed } from "@/components/log/entry-row";
import { useLogSheet, type LogRequest } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { Monogram } from "@/components/shell/brand";
import { InstallCard } from "@/components/install-card";
import { KIND_META, TONES, describeActivity, type LogKind } from "@/lib/domain";
import { useMembers, useNow, usePet } from "@/lib/hooks";
import { useCtx } from "@/lib/session";
import { accidentFreeStreak, dailyStats, lastOfCategory, openSleep } from "@/lib/stats";
import { updateRow, useRows } from "@/lib/store";
import { ago, ageText, fmtDayLong, fmtDuration, greeting, homeForText, minutesBetween, todayKey, until } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { Reminder } from "@/lib/types";

export default function HomePage() {
  const ctx = useCtx();
  const pet = usePet();
  const now = useNow(30_000);
  const activities = useRows("activities");
  const sessions = useRows("training_sessions");
  const reminders = useRows("reminders");
  const members = useMembers();
  const { open } = useLogSheet();
  const today = todayKey(now);

  const stats = useMemo(() => dailyStats(today, today, activities, sessions, now)[0], [today, activities, sessions, now]);
  const streak = useMemo(() => accidentFreeStreak(activities, today), [activities, today]);
  const sleeping = openSleep(activities);
  const lastMeal = lastOfCategory(activities, "meal");
  const lastToilet = lastOfCategory(activities, "toilet");
  const { entries } = useFeed();
  const recent = entries.slice(0, 6);
  const upcoming = useMemo(() => reminders.filter((r) => !r.completed_at).slice(0, 4), [reminders]);

  const quick: { kind: LogKind; label: string; req: LogRequest; active?: boolean }[] = [
    { kind: "meal", label: "Meal", req: { kind: "meal" } },
    { kind: "toilet", label: "Toilet", req: { kind: "toilet" } },
    { kind: "sleep", label: sleeping ? "Wake up" : "Sleep", req: { kind: "sleep" }, active: Boolean(sleeping) },
    { kind: "activity", label: "Play", req: { kind: "activity" } },
    { kind: "training", label: "Training", req: { kind: "training" } },
    { kind: "memory", label: "Memory", req: { kind: "memory" } },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting */}
      <header className="flex items-start justify-between gap-4 pt-1">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{fmtDayLong(today)}</p>
          <h1 className="mt-0.5 font-display text-[30px] font-semibold leading-tight">
            {greeting(now)}, {ctx.member.display_name}
          </h1>
        </div>
        <SettingsButton />
      </header>

      {/* Hero */}
      <section className="relative aspect-[4/3] overflow-hidden rounded-[28px] shadow-card md:aspect-[16/8]">
        {pet?.photo_path ? (
          <StorageImage path={pet.photo_path} className="absolute inset-0 size-full" />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-secondary via-secondary-soft to-background">
            <div className="absolute right-6 top-6">
              <Monogram className="size-14 text-[30px]" />
            </div>
            <Link
              href="/settings/"
              className="glass absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-foreground"
            >
              <Camera className="size-3.5" /> Add Ralph&apos;s photo
            </Link>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[rgb(40_32_24/0.72)] via-[rgb(40_32_24/0.12)] to-transparent" />
        {sleeping && (
          <div className="glass absolute right-4 top-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-sleep">
            <Moon className="size-3.5 animate-pulse-soft" /> Asleep · {fmtDuration(minutesBetween(sleeping.occurred_at, now))}
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 p-5 text-white md:p-7">
          <p className="text-[13px] font-medium text-white/80">{pet?.breed}</p>
          <h2 className="font-display text-[46px] font-semibold leading-[0.95] tracking-tight">{pet?.name ?? "Ralph"}</h2>
          <p className="mt-2 text-sm text-white/85">
            {[ageText(pet?.date_of_birth, now), homeForText(pet?.date_joined, now)].filter(Boolean).join(" · ") ||
              "Add his birthday in Settings"}
          </p>
        </div>
      </section>

      {/* Last meal / toilet */}
      <section className="grid grid-cols-2 gap-3">
        <LastCard
          kind="meal"
          icon={Utensils}
          label="Last meal"
          when={lastMeal ? ago(lastMeal.occurred_at, now) : null}
          detail={lastMeal ? [describeActivity(lastMeal, now).title, describeActivity(lastMeal, now).subtitle].filter(Boolean).join(" · ") : "Nothing logged yet"}
          onClick={() => open({ kind: "meal" })}
        />
        <LastCard
          kind="toilet"
          icon={Droplets}
          label="Last toilet"
          when={lastToilet ? ago(lastToilet.occurred_at, now) : null}
          detail={lastToilet ? [describeActivity(lastToilet, now).title, describeActivity(lastToilet, now).subtitle].filter(Boolean).join(" · ") : "Nothing logged yet"}
          onClick={() => open({ kind: "toilet" })}
          warn={lastToilet ? describeActivity(lastToilet, now).flag === "accident" : false}
        />
      </section>

      {/* Quick log */}
      <section>
        <SectionHeader title="Quick log" />
        <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
          {quick.map((q) => {
            const Icon = q.kind === "sleep" && sleeping ? Sun : KIND_META[q.kind].icon;
            return (
              <button
                key={q.kind}
                type="button"
                onClick={() => open(q.req)}
                className={cn(
                  "press flex flex-col items-center gap-2.5 rounded-3xl bg-card px-2 pb-3.5 pt-4 shadow-card",
                  q.active && "ring-2 ring-sleep/40",
                )}
              >
                <IconChip kind={q.kind} icon={Icon} size="lg" />
                <span className="text-[13px] font-semibold">{q.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Today */}
      <section>
        <SectionHeader title="Today" action={<Link href="/insights/" className="text-sm font-medium text-primary">Insights</Link>} />
        <Card className="p-5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Ring
              value={stats.meals}
              max={pet?.meals_per_day ?? 3}
              color={TONES.meal.hex}
              label="Meals"
              caption={`${stats.meals} of ${pet?.meals_per_day ?? 3}`}
            />
            <Ring
              value={stats.successes}
              max={Math.max(1, stats.toiletTotal)}
              color={TONES.toilet.hex}
              label="Toilet"
              caption={stats.toiletTotal ? `${stats.successes}/${stats.toiletTotal} outside` : "None yet"}
              big={stats.toiletTotal ? `${Math.round((stats.successes / stats.toiletTotal) * 100)}%` : "–"}
            />
            <Ring
              value={stats.trainingSessions}
              max={Math.max(1, pet?.training_goal_per_day ?? 3)}
              color={TONES.training.hex}
              label="Training"
              caption={`${stats.trainingSessions} of ${pet?.training_goal_per_day ?? 3}`}
            />
          </div>
          <div className="mt-5 grid grid-cols-3 divide-x divide-border/80 rounded-2xl bg-background/70 py-3 text-center">
            <MiniStat label="Sleep" value={stats.sleepMinutes ? fmtDuration(stats.sleepMinutes) : "–"} />
            <MiniStat label="Play" value={stats.playMinutes ? fmtDuration(stats.playMinutes) : "–"} />
            <MiniStat
              label={stats.accidents ? "Accidents" : "Accident-free"}
              value={stats.accidents ? String(stats.accidents) : streak ? `${streak} ${streak === 1 ? "day" : "days"}` : "–"}
              warn={stats.accidents > 0}
            />
          </div>
        </Card>
      </section>

      <InstallCard />

      {/* Reminders */}
      <section>
        <SectionHeader
          title="Reminders"
          action={
            <button type="button" onClick={() => open({ kind: "reminder" })} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
              <Plus className="size-4" /> Add
            </button>
          }
        />
        <Card className="p-2">
          {upcoming.length ? (
            upcoming.map((r) => <ReminderRow key={r.id} reminder={r} now={now} onOpen={() => open({ kind: "reminder", edit: r })} />)
          ) : (
            <button
              type="button"
              onClick={() => open({ kind: "reminder" })}
              className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm text-muted-foreground hover:bg-muted/60"
            >
              <Bell className="size-5 text-subtle-foreground" />
              Nothing coming up. Add vet visits, worming or vaccinations.
            </button>
          )}
        </Card>
      </section>

      {/* Recent */}
      <section>
        <SectionHeader
          title="Recent"
          action={
            <Link href="/log/" className="inline-flex items-center text-sm font-medium text-primary">
              Daily Log <ChevronRight className="size-4" />
            </Link>
          }
        />
        <Card className="p-2">
          {recent.length ? (
            recent.map((e) => <EntryRow key={e.key} entry={e} members={members} />)
          ) : (
            <EmptyState title="A fresh page" className="py-8">
              Use the quick log buttons above — whatever you or the others log appears here instantly.
            </EmptyState>
          )}
        </Card>
      </section>
    </div>
  );
}

function LastCard({
  kind,
  icon,
  label,
  when,
  detail,
  onClick,
  warn,
}: {
  kind: LogKind;
  icon: typeof Utensils;
  label: string;
  when: string | null;
  detail: string;
  onClick: () => void;
  warn?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} className="press rounded-3xl bg-card p-4 text-left shadow-card">
      <div className="flex items-center gap-2">
        <IconChip kind={kind} icon={icon} size="sm" />
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      </div>
      <p className="mt-3 font-display text-[22px] font-semibold leading-tight">{when ?? "—"}</p>
      <p className={cn("mt-0.5 truncate text-[13px]", warn ? "text-clay" : "text-muted-foreground")}>{detail}</p>
    </button>
  );
}

function Ring({
  value,
  max,
  color,
  label,
  caption,
  big,
}: {
  value: number;
  max: number;
  color: string;
  label: string;
  caption: string;
  big?: string;
}) {
  return (
    <div className="flex flex-col items-center">
      <ProgressRing value={value} max={max} size={76} stroke={7} color={color}>
        <span className="font-display text-xl font-semibold tabular">{big ?? value}</span>
      </ProgressRing>
      <p className="mt-2 text-[13px] font-semibold">{label}</p>
      <p className="text-xs text-muted-foreground">{caption}</p>
    </div>
  );
}

function MiniStat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="px-2">
      <p className={cn("font-display text-lg font-semibold tabular", warn && "text-clay")}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

function nextDue(r: Reminder, now: Date): string {
  const d = new Date(r.due_at);
  do {
    if (r.repeat === "daily") d.setDate(d.getDate() + 1);
    else if (r.repeat === "weekly") d.setDate(d.getDate() + 7);
    else d.setMonth(d.getMonth() + 1);
  } while (d <= now);
  return d.toISOString();
}

function ReminderRow({ reminder: r, now, onOpen }: { reminder: Reminder; now: Date; onOpen: () => void }) {
  const ctx = useCtx();
  const overdue = new Date(r.due_at) < now;
  async function complete() {
    const res =
      r.repeat === "none"
        ? await updateRow("reminders", r.id, { completed_at: new Date().toISOString(), completed_by: ctx.member.id })
        : await updateRow("reminders", r.id, { due_at: nextDue(r, now) });
    if (!res.ok) toast.error(res.error);
    else toast.success(r.repeat === "none" ? `Done: ${r.title}` : `Done — next one ${until(nextDue(r, now), now)}`);
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl px-2 py-2">
      <button
        type="button"
        aria-label={`Mark ${r.title} done`}
        onClick={() => void complete()}
        className="press grid size-9 shrink-0 place-items-center rounded-full border-2 border-border text-transparent hover:border-sage hover:text-sage"
      >
        <Check className="size-4" />
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <p className="truncate text-[15px] font-medium">{r.title}</p>
        <p className={cn("text-[13px]", overdue ? "text-clay" : "text-muted-foreground")}>
          {until(r.due_at, now)}
          {r.repeat !== "none" ? ` · repeats ${r.repeat}` : ""}
        </p>
      </button>
    </div>
  );
}
