"use client";

import { Check, Repeat } from "lucide-react";
import { toast } from "sonner";
import { useMembers } from "@/lib/hooks";
import { useCtx } from "@/lib/session";
import { updateRow } from "@/lib/store";
import { nextDue, reminderStatus, type ReminderStatus } from "@/lib/reminders";
import { fmtDateTime, fmtTime, until } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { Reminder } from "@/lib/types";

// The tick-off row shared by Home, the Daily Log and the Reminders list. Maths lives in lib/reminders.ts.

/**
 * Calendar marks. Shape tells them apart as well as colour (the soft palette's colours are too
 * close to rely on alone): ring = coming up, dot = done, dash = overdue.
 */
export const STATUS_MARK: Record<ReminderStatus, string> = {
  upcoming: "size-1.5 rounded-full border-[1.5px] border-primary",
  done: "size-1.5 rounded-full bg-sage",
  overdue: "h-1.5 w-2.5 rounded-full bg-clay",
};

/** The same marks on the selected (filled) day. */
export const STATUS_MARK_ON_PRIMARY: Record<ReminderStatus, string> = {
  upcoming: "size-1.5 rounded-full border-[1.5px] border-primary-foreground",
  done: "size-1.5 rounded-full bg-sage ring-1 ring-primary-foreground",
  overdue: "h-1.5 w-2.5 rounded-full bg-clay ring-1 ring-primary-foreground",
};

/**
 * One reminder with a tick button. `when` picks how its time reads: "relative" ("tomorrow 09:00"),
 * "time" ("09:00", for a day's agenda) or "date" ("Tue, 8 Dec · 09:30", for lists across months).
 */
export function ReminderRow({
  reminder: r,
  now,
  onOpen,
  at = r.due_at,
  projected = false,
  when = "relative",
}: {
  reminder: Reminder;
  now: Date;
  onOpen: () => void;
  at?: string;
  projected?: boolean;
  when?: "relative" | "time" | "date";
}) {
  const ctx = useCtx();
  const members = useMembers();
  const status = projected ? "upcoming" : reminderStatus(r, now);
  const done = status === "done";

  async function toggle() {
    if (done) {
      const res = await updateRow("reminders", r.id, { completed_at: null, completed_by: null });
      if (!res.ok) toast.error(res.error);
      else toast.success(`Back on the list: ${r.title}`);
      return;
    }
    const res =
      r.repeat === "none"
        ? await updateRow("reminders", r.id, { completed_at: new Date().toISOString(), completed_by: ctx.member.id })
        : await updateRow("reminders", r.id, { due_at: nextDue(r, now) });
    if (!res.ok) toast.error(res.error);
    else toast.success(r.repeat === "none" ? `Done: ${r.title}` : `Done — next one ${until(nextDue(r, now), now)}`);
  }

  const time = when === "time" ? fmtTime(at) : when === "date" ? fmtDateTime(at) : done ? fmtDateTime(at) : until(at, now);
  const by = done ? members.find((m) => m.id === r.completed_by)?.display_name : undefined;
  const detail = [
    time,
    done ? (by ? `Done by ${by}` : "Done") : null,
    status === "overdue" && when !== "relative" ? "Overdue" : null,
    r.repeat !== "none" ? `repeats ${r.repeat}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex items-center gap-3 rounded-2xl px-2 py-2">
      {projected ? (
        <span className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-dashed border-border text-subtle-foreground" aria-hidden>
          <Repeat className="size-4" />
        </span>
      ) : (
        <button
          type="button"
          aria-label={done ? `Mark ${r.title} not done` : `Mark ${r.title} done`}
          aria-pressed={done}
          onClick={() => void toggle()}
          className={cn(
            "press grid size-9 shrink-0 place-items-center rounded-full border-2",
            done
              ? "border-sage bg-sage text-primary-foreground"
              : "border-border text-transparent hover:border-sage hover:text-sage",
          )}
        >
          <Check className="size-4" />
        </button>
      )}
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <p className={cn("truncate text-[15px] font-medium", done && "text-muted-foreground line-through decoration-border")}>
          {r.title}
        </p>
        <p className={cn("text-[13px]", status === "overdue" ? "text-clay" : "text-muted-foreground")}>{detail}</p>
      </button>
    </div>
  );
}
