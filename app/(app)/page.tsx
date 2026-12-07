"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { AlarmClock, Bell, Camera, ChevronRight, Droplets, Moon, Plus, Sprout, Utensils } from "lucide-react";
import { Card, SectionHeader } from "@/components/ui/card";
import { EmptyState, IconChip, ProgressRing } from "@/components/ui/misc";
import { StorageImage } from "@/components/storage-image";
import { EntryRow, useFeed } from "@/components/log/entry-row";
import { useLogSheet } from "@/components/log/log-sheet";
import { QuickLog } from "@/components/log/quick-log";
import { SettingsButton } from "@/components/shell/app-shell";
import { Monogram } from "@/components/shell/brand";
import { InstallCard } from "@/components/install-card";
import { ReminderRow } from "@/components/reminders";
import { TONES, describeActivity, feedFromActivity, type LogKind } from "@/lib/domain";
import { useMembers, useNow, usePet } from "@/lib/hooks";
import { useCtx } from "@/lib/session";
import { homeNight, wakeText } from "@/lib/sleep";
import { accidentFreeStreak, dailyStats, lastOfCategory, openSleep, socialWindow, toiletHint, SOCIAL_WINDOW_CLOSING_DAYS, SOCIAL_WINDOW_SHUT_DAYS, type SocialWindow } from "@/lib/stats";
import { mealHint } from "@/lib/routine";
import { useRows } from "@/lib/store";
import { addDaysKey, ago, ageText, fmtDayLong, fmtDayShort, fmtDuration, greeting, homeForText, minutesBetween, todayKey } from "@/lib/time";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const ctx = useCtx();
  const pet = usePet();
  const now = useNow(30_000);
  const activities = useRows("activities");
  const sessions = useRows("training_sessions");
  const reminders = useRows("reminders");
  const socialItems = useRows("socialisation_experiences");
  const members = useMembers();
  const { open } = useLogSheet();
  const today = todayKey(now);

  // Yesterday too: "last night" is the night that started yesterday evening (it's still going at 3am).
  const [yesterday, stats] = useMemo(
    () => dailyStats(addDaysKey(today, -1), today, activities, sessions, now),
    [today, activities, sessions, now],
  );
  const { night: lastNight, label: nightLabel } = homeNight(stats.night, yesterday.night);
  const toilet = useMemo(() => toiletHint(activities, now), [activities, now]);
  const meal = useMemo(() => mealHint(pet?.meal_times, activities, now), [pet?.meal_times, activities, now]);
  const social = useMemo(() => socialWindow(pet?.date_of_birth, socialItems, today), [pet?.date_of_birth, socialItems, today]);
  const streak = useMemo(() => accidentFreeStreak(activities, today), [activities, today]);
  const sleeping = openSleep(activities);
  const lastMeal = lastOfCategory(activities, "meal");
  const lastToilet = lastOfCategory(activities, "toilet");
  const { entries } = useFeed();
  const recent = entries.slice(0, 6);
  const upcoming = useMemo(() => reminders.filter((r) => !r.completed_at).slice(0, 4), [reminders]);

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
            <Link
              href="/settings/"
              className="glass absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-foreground"
            >
              <Camera className="size-3.5" /> Add Ralph&apos;s photo
            </Link>
          </div>
        )}
        {/* Shading for the white text. It sits over the "Add photo" link, so it must let taps through. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[rgb(40_32_24/0.72)] via-[rgb(40_32_24/0.12)] to-transparent" />
        {/* Top right: the placeholder (no photo yet) with the Asleep badge under it, so they never overlap. */}
        {(!pet?.photo_path || sleeping) && (
          <div className="absolute right-5 top-5 flex flex-col items-end gap-2.5">
            {!pet?.photo_path && <Monogram className="size-14 text-[30px]" />}
            {sleeping && (
              <div className="glass inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-sleep">
                <Moon className="size-3.5 animate-pulse-soft" /> Asleep · {fmtDuration(minutesBetween(sleeping.occurred_at, now))}
              </div>
            )}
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
          onClick={() =>
            lastMeal && !meal?.due ? open({ kind: "detail", entry: feedFromActivity(lastMeal, now) }) : open({ kind: "meal" })
          }
          highlight={meal?.due}
          extra={
            meal &&
            (meal.due ? (
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <AlarmClock className="size-3.5 shrink-0 text-activity" /> {meal.name} due · {meal.time}
              </span>
            ) : (
              <>
                Next · {meal.name} {meal.time}
              </>
            ))
          }
        />
        <LastCard
          kind="toilet"
          icon={Droplets}
          label="Last toilet"
          when={lastToilet ? ago(lastToilet.occurred_at, now) : null}
          detail={lastToilet ? [describeActivity(lastToilet, now).title, describeActivity(lastToilet, now).subtitle].filter(Boolean).join(" · ") : "Nothing logged yet"}
          onClick={() => (lastToilet ? open({ kind: "detail", entry: feedFromActivity(lastToilet, now) }) : open({ kind: "toilet" }))}
          warn={lastToilet ? describeActivity(lastToilet, now).flag === "accident" : false}
          highlight={toilet?.due}
          extra={
            toilet &&
            (toilet.due ? (
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <AlarmClock className="size-3.5 shrink-0 text-activity" /> Due out · usually every {fmtDuration(toilet.usualMinutes)}
              </span>
            ) : (
              <>Usually every {fmtDuration(toilet.usualMinutes)}</>
            ))
          }
        />
      </section>

      {/* Quick log */}
      <section>
        <SectionHeader title="Quick log" />
        <QuickLog sleeping={sleeping} now={now} />
      </section>

      {/* Today */}
      <section>
        <SectionHeader title="Today" action={<Link href="/insights/" className="text-sm font-medium text-primary">Insights</Link>} />
        <Card className="p-5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Ring
              value={stats.meals}
              max={pet?.meals_per_day ?? 3}
              color={TONES.meal.color}
              label="Meals"
              caption={`${stats.meals} of ${pet?.meals_per_day ?? 3}`}
            />
            <Ring
              value={stats.successes}
              max={Math.max(1, stats.toiletTotal)}
              color={TONES.toilet.color}
              label="Toilet"
              caption={stats.toiletTotal ? `${stats.successes}/${stats.toiletTotal} outside` : "None yet"}
              big={stats.toiletTotal ? `${Math.round((stats.successes / stats.toiletTotal) * 100)}%` : "–"}
            />
            <Ring
              value={stats.trainingSessions}
              max={Math.max(1, pet?.training_goal_per_day ?? 3)}
              color={TONES.training.color}
              label="Training"
              caption={`${stats.trainingSessions} of ${pet?.training_goal_per_day ?? 3}`}
            />
          </div>
          <div className="mt-5 grid grid-cols-3 divide-x divide-border/80 rounded-2xl bg-background/70 py-3 text-center">
            <MiniStat
              label={nightLabel}
              value={lastNight ? fmtDuration(lastNight.asleepMinutes) : "–"}
              note={lastNight ? wakeText(lastNight.wakeUps.length) : undefined}
            />
            <MiniStat label="Wees · poos" value={stats.toiletTotal ? `${stats.wees} · ${stats.poos}` : "–"} />
            <MiniStat
              label={stats.accidents ? "Accidents" : "Accident-free"}
              value={stats.accidents ? String(stats.accidents) : streak ? `${streak} ${streak === 1 ? "day" : "days"}` : "–"}
              warn={stats.accidents > 0}
            />
          </div>
        </Card>
      </section>

      {social && <SocialCountdown w={social} />}

      <InstallCard />

      {/* Reminders */}
      <section>
        <SectionHeader
          title="Reminders"
          action={
            <div className="flex items-center gap-4">
              <Link href="/log/" className="inline-flex items-center text-sm font-medium text-primary">
                Calendar <ChevronRight className="size-4" />
              </Link>
              <button type="button" onClick={() => open({ kind: "reminder" })} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
                <Plus className="size-4" /> Add
              </button>
            </div>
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
  highlight,
  extra,
}: {
  kind: LogKind;
  icon: typeof Utensils;
  label: string;
  when: string | null;
  detail: string;
  onClick: () => void;
  warn?: boolean;
  /** Draws attention to the card (he's due out). */
  highlight?: boolean;
  extra?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("press rounded-3xl p-4 text-left shadow-card", highlight ? "bg-activity-soft ring-2 ring-activity/45" : "bg-card")}
    >
      <div className="flex items-center gap-2">
        <IconChip kind={kind} icon={icon} size="sm" />
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      </div>
      <p className="mt-3 font-display text-[22px] font-semibold leading-tight">{when ?? "—"}</p>
      <p className={cn("mt-0.5 line-clamp-2 text-[13px] leading-snug", warn ? "text-clay" : "text-muted-foreground")}>{detail}</p>
      {extra && <p className="mt-1.5 text-[12px] leading-snug text-muted-foreground">{extra}</p>}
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

function MiniStat({ label, value, warn, note }: { label: string; value: string; warn?: boolean; note?: string }) {
  return (
    <div className="px-2">
      <p className={cn("font-display text-lg font-semibold tabular", warn && "text-clay")}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Home countdown to the end of the socialisation window, with what's still to introduce. */
function SocialCountdown({ w }: { w: SocialWindow }) {
  const at = (days: number) => `${Math.min(100, (days / SOCIAL_WINDOW_SHUT_DAYS) * 100)}%`;
  const names = w.toIntroduce.slice(0, 4).map((i) => i.name);
  const more = w.toIntroduce.length - names.length;
  return (
    <section>
      <SectionHeader
        title="Socialisation"
        action={
          <Link href="/development/?tab=social" className="inline-flex items-center text-sm font-medium text-primary">
            Checklist <ChevronRight className="size-4" />
          </Link>
        }
      />
      <Link href="/development/?tab=social" className="press block rounded-3xl bg-card p-5 shadow-card">
        <div className="flex items-start gap-3">
          <IconChip kind="training" icon={Sprout} size="sm" />
          <div className="min-w-0">
            <p className="font-display text-[22px] font-semibold leading-tight">
              {w.daysLeft === 0 ? "Last day of the window" : `${w.daysLeft} ${w.daysLeft === 1 ? "day" : "days"} left`}
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {w.phase === "open"
                ? `Getting used to new things is easiest before about 12 weeks. The window is mostly shut by 16 weeks, on ${fmtDayShort(w.shutsOn)}.`
                : `The window is closing now. It's mostly shut by 16 weeks, on ${fmtDayShort(w.shutsOn)}.`}
            </p>
          </div>
        </div>

        {/* 0 → 16 weeks, with the closing stretch (12–16) shaded */}
        <div className="mt-4" aria-hidden>
          <div className="relative h-2 rounded-full bg-muted">
            <div className="absolute inset-y-0 right-0 rounded-r-full bg-secondary" style={{ left: at(SOCIAL_WINDOW_CLOSING_DAYS) }} />
            <div className="absolute inset-y-0 left-0 rounded-l-full bg-sage" style={{ width: at(w.ageDays) }} />
            <span
              className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-foreground"
              style={{ left: at(w.ageDays) }}
            />
          </div>
          <div className="relative mt-1.5 h-4 text-[11px] text-muted-foreground">
            <span className="absolute left-0">Birth</span>
            <span className="absolute -translate-x-1/2" style={{ left: at(8 * 7) }}>8 wks</span>
            <span className="absolute -translate-x-1/2" style={{ left: at(SOCIAL_WINDOW_CLOSING_DAYS) }}>12</span>
            <span className="absolute right-0">16 wks</span>
          </div>
        </div>

        <p className="mt-4 text-[14px] font-semibold">
          {w.toIntroduce.length ? `${w.toIntroduce.length} still to introduce` : "Everything's been introduced"}
          {w.needsPractice.length ? <span className="font-normal text-muted-foreground"> · {w.needsPractice.length} {w.needsPractice.length === 1 ? "needs" : "need"} practice</span> : null}
        </p>
        {names.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {names.map((n) => (
              <span key={n} className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
                {n}
              </span>
            ))}
            {more > 0 && <span className="rounded-full px-1.5 py-1 text-xs text-muted-foreground">+{more} more</span>}
          </div>
        )}
      </Link>
    </section>
  );
}
