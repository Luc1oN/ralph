"use client";

import { useMemo } from "react";
import { CloudOff, Sparkles } from "lucide-react";
import { IconChip, MemberAvatar } from "@/components/ui/misc";
import { StorageImage } from "@/components/storage-image";
import { useLogSheet } from "./log-sheet";
import {
  KIND_META,
  PLAY_ICONS,
  feedFromActivity,
  feedFromMemory,
  feedFromSession,
  feedFromWeight,
  type FeedEntry,
  type LogKind,
} from "@/lib/domain";
import { useMembers } from "@/lib/hooks";
import { useRows, useStore, outbox } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Member, PlayDetails } from "@/lib/types";

export function EntryRow({ entry, members, compact = false }: { entry: FeedEntry; members: Member[]; compact?: boolean }) {
  const { open } = useLogSheet();
  const pendingCount = useStore((s) => s.pending);
  const pending = useMemo(
    () => pendingCount > 0 && outbox().some((i) => i.row.id === entry.source.row.id),
    [pendingCount, entry.source.row.id],
  );
  const src = entry.source;
  const Icon =
    src.table === "activities" && src.row.category === "activity"
      ? PLAY_ICONS[(src.row.details as PlayDetails).type]
      : KIND_META[entry.kind].icon;
  const who = members.find((m) => m.id === entry.created_by)?.display_name;

  return (
    <button
      type="button"
      onClick={() => open({ kind: "detail", entry })}
      className="press flex w-full items-center gap-3.5 rounded-2xl px-2 py-2.5 text-left hover:bg-muted/60"
    >
      {src.table === "memories" && src.row.photo_path ? (
        <StorageImage path={src.row.photo_path} thumb className="size-11 shrink-0 rounded-2xl" />
      ) : (
        <IconChip kind={entry.kind} icon={Icon} />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15px] font-semibold">{entry.title}</span>
          {entry.flag === "accident" && <span className="size-1.5 shrink-0 rounded-full bg-clay" aria-label="Accident" />}
          {entry.flag === "ongoing" && <span className="size-1.5 shrink-0 animate-pulse-soft rounded-full bg-sleep" />}
          {entry.flag === "milestone" && <Sparkles className="size-3.5 shrink-0 text-primary" />}
        </span>
        {entry.subtitle && (
          <span className={cn("mt-0.5 block truncate text-[13px]", entry.flag === "accident" ? "text-clay" : "text-muted-foreground")}>
            {entry.subtitle}
          </span>
        )}
        {!compact && entry.notes && <span className="mt-0.5 block truncate text-[13px] italic text-muted-foreground">“{entry.notes}”</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-[13px] font-medium tabular text-muted-foreground">{entry.timeLabel}</span>
        <span className="flex items-center gap-1.5 text-[11px] text-subtle-foreground">
          {pending && <CloudOff className="size-3 text-clay" aria-label="Waiting to sync" />}
          {!compact && who}
          <MemberAvatar members={members} memberId={entry.created_by} size="xs" />
        </span>
      </span>
    </button>
  );
}

/** Build feed entries from all loggable tables, newest first. */
export function useFeed(filter?: { kinds?: LogKind[]; from?: number; to?: number; member?: string }) {
  const activities = useRows("activities");
  const sessions = useRows("training_sessions");
  const weights = useRows("weight_records");
  const memories = useRows("memories");
  const skills = useRows("training_skills");
  const members = useMembers();
  const entries = useMemo(() => {
    const skillMap = new Map(skills.map((s) => [s.id, s]));
    const inRange = (iso: string) => {
      const t = new Date(iso).getTime();
      return (filter?.from === undefined || t >= filter.from) && (filter?.to === undefined || t < filter.to);
    };
    const want = (k: LogKind) => !filter?.kinds || filter.kinds.includes(k);
    const out: FeedEntry[] = [];
    for (const a of activities) {
      if (!want(a.category)) continue;
      // Sleeps show on the day they started; an open sleep always shows today.
      if (inRange(a.occurred_at)) out.push(feedFromActivity(a));
    }
    if (want("training")) for (const s of sessions) if (inRange(s.occurred_at)) out.push(feedFromSession(s, skillMap));
    // Weigh-ins and memories go on their own date, not the day someone typed them in.
    if (want("weight")) for (const w of weights) { const e = feedFromWeight(w); if (inRange(e.at)) out.push(e); }
    if (want("memory")) for (const m of memories) { const e = feedFromMemory(m); if (inRange(e.at)) out.push(e); }
    const filtered = filter?.member ? out.filter((e) => e.created_by === filter.member) : out;
    return filtered.sort((a, b) => b.at.localeCompare(a.at));
  }, [activities, sessions, weights, memories, skills, filter?.kinds, filter?.from, filter?.to, filter?.member]);
  return { entries, members };
}
