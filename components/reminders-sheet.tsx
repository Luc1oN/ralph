"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, SectionHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { ReminderRow } from "@/components/reminders";
import { useLogSheet, type LogRequest } from "@/components/log/log-sheet";
import { useRows } from "@/lib/store";

// Every reminder in one list: what's still to do, then what's been done (Ralph's appointment
// history). Opened from the Daily Log ("Reminders") and Home ("All").

const DONE_PREVIEW = 8;

export function RemindersSheet({
  open,
  onOpenChange,
  now,
  newDue,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  now: Date;
  /** Starting time for "Add a reminder" (the day picked in the calendar). */
  newDue?: string;
}) {
  const reminders = useRows("reminders");
  const { open: openForm } = useLogSheet();
  const [showAllDone, setShowAllDone] = useState(false);
  const todo = useMemo(() => reminders.filter((r) => !r.completed_at), [reminders]);
  const done = useMemo(
    () => reminders.filter((r) => r.completed_at).sort((a, b) => b.due_at.localeCompare(a.due_at)),
    [reminders],
  );

  // One sheet at a time: close this one, then open the form.
  const show = (req: LogRequest) => {
    onOpenChange(false);
    setTimeout(() => openForm(req), 180);
  };
  const add = () => show({ kind: "reminder", due: newDue });

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Reminders"
      description={reminders.length ? `${todo.length} to do · ${done.length} done` : "Vet visits, worming, vaccinations"}
    >
      {reminders.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="Nothing booked yet"
          action={
            <Button onClick={add}>
              <Plus /> Add a reminder
            </Button>
          }
        >
          Add vet visits, worming and vaccinations. Add past ones too, so you have a record of what Ralph has had.
        </EmptyState>
      ) : (
        <div className="space-y-6 pb-4">
          <Button variant="secondary" className="w-full" onClick={add}>
            <Plus /> Add a reminder
          </Button>
          <section>
            <SectionHeader title="Still to do" />
            <Card className="p-2">
              {todo.length ? (
                todo.map((r) => <ReminderRow key={r.id} reminder={r} when="date" now={now} onOpen={() => show({ kind: "reminder", edit: r })} />)
              ) : (
                <p className="px-3 py-3 text-sm text-muted-foreground">All done. Nothing waiting.</p>
              )}
            </Card>
          </section>
          {done.length > 0 && (
            <section>
              <SectionHeader
                title="Done"
                action={
                  done.length > DONE_PREVIEW ? (
                    <button type="button" onClick={() => setShowAllDone((v) => !v)} className="text-sm font-medium text-primary">
                      {showAllDone ? "Show fewer" : `Show all ${done.length}`}
                    </button>
                  ) : undefined
                }
              />
              <Card className="p-2">
                {(showAllDone ? done : done.slice(0, DONE_PREVIEW)).map((r) => (
                  <ReminderRow key={r.id} reminder={r} when="date" now={now} onOpen={() => show({ kind: "reminder", edit: r })} />
                ))}
              </Card>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
