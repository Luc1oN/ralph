"use client";

import { useEffect, useState } from "react";
import { FileDown, FileJson, Sheet as SheetIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { assembleExport, deliverFiles, exportFiles, type ExportBundle, type ExportData } from "@/lib/export";
import { usePet } from "@/lib/hooks";
import { useCtx } from "@/lib/session";
import { fetchAll } from "@/lib/store";
import { isNetworkError } from "@/lib/supabase";
import { fmtDate } from "@/lib/time";
import { plural } from "@/lib/utils";

/** Every row the household has, straight from the server (the app only keeps recent weeks in memory). */
async function fetchExportData(householdId: string): Promise<ExportData> {
  const all = <K extends Parameters<typeof fetchAll>[0]>(name: K, order: string) =>
    fetchAll(name, (q) => q.select("*").eq("household_id", householdId).order(order, { ascending: true }));
  const [pets, members, activities, skills, sessions, social, weights, memories, reminders] = await Promise.all([
    all("pets", "created_at"),
    all("household_members", "created_at"),
    all("activities", "occurred_at"),
    all("training_skills", "sort_order"),
    all("training_sessions", "occurred_at"),
    all("socialisation_experiences", "sort_order"),
    all("weight_records", "measured_on"),
    all("memories", "taken_on"),
    all("reminders", "due_at"),
  ]);
  return { pets, members, activities, skills, sessions, social, weights, memories, reminders };
}

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; bundle: ExportBundle }
  | { status: "error"; message: string };

/**
 * Settings → Your data. Two taps on purpose: the first gathers everything from the server, the
 * second opens the share sheet. iPhones only allow the share sheet straight after a tap, so it
 * can't follow a slow download in the same tap.
 */
export function ExportCard() {
  const ctx = useCtx();
  const pet = usePet();
  const [state, setState] = useState<State>({ status: "idle" });
  const [canShare, setCanShare] = useState(false);
  const name = pet?.name ?? "Ralph";
  const breed = pet?.breed?.trim().toLowerCase() || "his breed";

  useEffect(() => {
    try {
      setCanShare(Boolean(navigator.canShare?.({ files: [new File(["{}"], "test.json", { type: "application/json" })] })));
    } catch {
      setCanShare(false);
    }
  }, []);

  async function prepare() {
    setState({ status: "loading" });
    try {
      setState({ status: "ready", bundle: assembleExport(await fetchExportData(ctx.household.id)) });
    } catch (e) {
      setState({
        status: "error",
        message: isNetworkError(e)
          ? "You're offline. Connect to the internet so the export includes everything."
          : "Couldn't gather the data just now. Try again in a moment.",
      });
    }
  }

  async function send(bundle: ExportBundle, format: "json" | "csv") {
    const files = exportFiles(bundle, format);
    const res = await deliverFiles(files, `${name}'s data`);
    if (res === "downloaded") toast.success(files.length > 1 ? `${files.length} files downloaded` : "File downloaded");
    else if (res === "shared") toast.success("Exported");
  }

  return (
    <Card className="p-2">
      <div className="flex items-start gap-3 rounded-2xl px-3 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
          <FileDown className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">Export {name}&apos;s data</p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
            Everything you&apos;ve logged, with his age in weeks on every entry, so you can compare him with what&apos;s typical for
            a {breed} at that age.
          </p>
        </div>
      </div>

      <div className="px-3 pb-3">
        {state.status === "ready" ? (
          <>
            <p className="mb-3 rounded-2xl bg-muted/60 px-3 py-2.5 text-[13px] text-muted-foreground">
              Ready: {plural(state.bundle.summary.records, "entry", "entries")}
              {state.bundle.summary.firstDay
                ? ` from ${fmtDate(state.bundle.summary.firstDay)} to ${fmtDate(state.bundle.summary.lastDay)}`
                : ""}
              {state.bundle.summary.ageRange ? ` (${state.bundle.summary.ageRange})` : ""}.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button onClick={() => void send(state.bundle, "json")}>
                <FileJson /> {canShare ? "Share" : "Download"} for analysis
              </Button>
              <Button variant="outline" onClick={() => void send(state.bundle, "csv")}>
                <SheetIcon /> {canShare ? "Share" : "Download"} spreadsheets
              </Button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              <span className="font-medium text-foreground">For analysis</span> is one JSON file with everything plus notes on what
              each field means. Hand it to Claude and ask how {name} compares with a typical {breed} his age.{" "}
              <span className="font-medium text-foreground">Spreadsheets</span> are CSV files (weekly and daily summaries, weights,
              every entry) for Excel or Numbers.
            </p>
          </>
        ) : (
          <>
            {state.status === "error" && <p className="mb-2 text-[13px] text-clay">{state.message}</p>}
            <Button variant="secondary" className="w-full" loading={state.status === "loading"} onClick={() => void prepare()}>
              {state.status === "loading" ? "Gathering everything…" : "Prepare export"}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}
