"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ChartColumn, CloudOff, House, Images, NotebookPen, RefreshCw, Settings, Sprout, WifiOff } from "lucide-react";
import { MemberAvatar, Skeleton } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { StorageImage } from "@/components/storage-image";
import { Wordmark } from "./brand";
import { useMembers, usePet } from "@/lib/hooks";
import { useCtx } from "@/lib/session";
import { openSleep } from "@/lib/stats";
import { flushOutbox, refresh, useRows, useStore } from "@/lib/store";
import { setRalphNight } from "@/lib/theme";
import { ageText } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { SleepDetails } from "@/lib/types";

// Five tabs, like most iPhone apps. Reminders and the calendar live at the top of the Daily Log.
export const NAV = [
  { href: "/", label: "Home", short: "Home", icon: House },
  { href: "/log/", label: "Daily Log", short: "Log", icon: NotebookPen },
  { href: "/development/", label: "Development", short: "Develop", icon: Sprout },
  { href: "/insights/", label: "Insights", short: "Insights", icon: ChartColumn },
  { href: "/memories/", label: "Memories", short: "Memories", icon: Images },
];

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p) || "/";

function useActive() {
  const path = norm(usePathname() ?? "/");
  // The old Calendar address now belongs to the Daily Log tab.
  return (href: string) => norm(href) === (path === "/calendar" ? "/log" : path);
}

/** Tells the theme when Ralph is down for the night, for "dark while he sleeps". */
function NightWatch() {
  const activities = useRows("activities");
  const sleep = openSleep(activities);
  const night = sleep && (sleep.details as SleepDetails).kind === "overnight" ? sleep.occurred_at : null;
  useEffect(() => setRalphNight(night), [night]);
  return null;
}

export function SettingsButton({ className }: { className?: string }) {
  const ctx = useCtx();
  const members = useMembers();
  return (
    <Link
      href="/settings/"
      aria-label="Settings"
      className={cn("press grid size-10 place-items-center rounded-full bg-card shadow-card md:hidden", className)}
    >
      <MemberAvatar members={members} memberId={ctx.member.id} size="md" className="size-8" />
    </Link>
  );
}

function StatusBanner() {
  const connection = useStore((s) => s.connection);
  const fromCache = useStore((s) => s.fromCache);
  const pending = useStore((s) => s.pending);
  const status = useStore((s) => s.status);
  if (status !== "ready") return null;
  // Only speak up when something is actually wrong (not during the first connect).
  if (connection !== "offline" && !fromCache && pending === 0) return null;
  const offline = connection === "offline" || fromCache;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center pt-[calc(env(safe-area-inset-top)+8px)] md:left-64">
      <button
        type="button"
        onClick={() => {
          void refresh();
          void flushOutbox();
        }}
        className="glass pointer-events-auto inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground shadow-card"
      >
        {offline ? <WifiOff className="size-3.5 text-clay" /> : <CloudOff className="size-3.5 text-clay" />}
        {offline ? "Offline — showing what's saved on this phone" : null}
        {!offline && pending > 0 ? `${pending} ${pending === 1 ? "entry" : "entries"} waiting to sync` : null}
        {offline && pending > 0 ? ` · ${pending} to sync` : null}
        <RefreshCw className="size-3.5 text-muted-foreground" />
      </button>
    </div>
  );
}

function Sidebar() {
  const active = useActive();
  const pet = usePet();
  const ctx = useCtx();
  const members = useMembers();
  const connection = useStore((s) => s.connection);
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border/70 bg-background-deep/50 px-4 pb-6 pt-8 md:flex">
      <div className="px-3">
        <Wordmark />
      </div>
      <nav className="mt-10 flex flex-col gap-1">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "press flex h-11 items-center gap-3 rounded-2xl px-3 text-[15px] font-medium",
              active(href) ? "bg-card text-foreground shadow-card" : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
            )}
          >
            <Icon className={cn("size-5", active(href) && "text-primary")} strokeWidth={1.8} />
            {label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto space-y-3">
        {pet && (
          <div className="flex items-center gap-3 rounded-3xl bg-card p-3 shadow-card">
            <StorageImage path={pet.photo_path} thumb className="size-11 rounded-2xl" />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-semibold leading-tight">{pet.name}</p>
              <p className="truncate text-xs text-muted-foreground">{ageText(pet.date_of_birth) ?? pet.breed}</p>
            </div>
          </div>
        )}
        <Link
          href="/settings/"
          className={cn(
            "press flex h-12 items-center gap-3 rounded-2xl px-3 text-[15px] font-medium",
            active("/settings/") ? "bg-card shadow-card" : "text-muted-foreground hover:bg-card/60",
          )}
        >
          <MemberAvatar members={members} memberId={ctx.member.id} size="sm" />
          <span className="flex-1 truncate">{ctx.member.display_name}</span>
          <span
            className={cn("size-2 rounded-full", connection === "live" ? "bg-sage" : "bg-clay")}
            title={connection === "live" ? "Live" : "Reconnecting"}
          />
          <Settings className="size-4" />
        </Link>
      </div>
    </aside>
  );
}

function BottomNav() {
  const active = useActive();
  return (
    <nav className="glass fixed inset-x-0 bottom-0 z-30 border-t border-border/60 pb-safe md:hidden">
      <div className="mx-auto grid h-[var(--nav-height)] max-w-lg grid-cols-5 px-1">
        {NAV.map(({ href, short, icon: Icon }) => {
          const on = active(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className="press flex flex-col items-center justify-center gap-1"
            >
              <span
                className={cn(
                  "grid h-8 w-12 place-items-center rounded-full transition-colors",
                  on ? "bg-primary-soft text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="size-[22px]" strokeWidth={on ? 2 : 1.7} />
              </span>
              <span className={cn("text-[12px] font-medium", on ? "text-foreground" : "text-muted-foreground")}>{short}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function LoadingBody() {
  return (
    <div className="space-y-4 pt-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="aspect-[4/3] w-full rounded-[28px] md:aspect-[21/9]" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-40" />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  return (
    <div className="min-h-dvh">
      <Sidebar />
      <StatusBanner />
      <main className="pb-nav pt-safe md:pb-12 md:pl-64">
        <div className="mx-auto w-full max-w-3xl px-4 pt-4 md:px-8 md:pt-10">
          {status === "ready" ? (
            <div className="animate-rise">{children}</div>
          ) : status === "error" ? (
            <div className="mt-20 text-center">
              <p className="font-display text-2xl font-semibold">Couldn&apos;t load Ralph&apos;s data</p>
              <p className="mt-2 text-sm text-muted-foreground">{error}</p>
              <Button className="mt-6" onClick={() => void refresh()}>
                Try again
              </Button>
            </div>
          ) : (
            <LoadingBody />
          )}
        </div>
      </main>
      <BottomNav />
      {status === "ready" && <NightWatch />}
    </div>
  );
}
