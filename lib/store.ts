"use client";

import { useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { isNetworkError, sb } from "./supabase";
import { addDaysKey, dayStart, todayKey } from "./time";
import { readLocal, removeLocal, uuid, writeLocal } from "./utils";
import type { HouseholdContext, TableName, Tables } from "./types";

// ---------------------------------------------------------------------------
// In-memory store of the household's data, kept live by Supabase Realtime.
// The database is the source of truth; this is a synchronised cache.
// ---------------------------------------------------------------------------

export const TABLES: TableName[] = [
  "households",
  "household_members",
  "pets",
  "activities",
  "training_skills",
  "training_sessions",
  "socialisation_experiences",
  "weight_records",
  "memories",
  "reminders",
];

type Row<K extends TableName> = Tables[K];
type TableState<K extends TableName> = { byId: Map<string, Row<K>>; list: Row<K>[] };

export type Connection = "connecting" | "live" | "offline";

type State = {
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  fromCache: boolean;
  connection: Connection;
  loadedFromDay: string | null; // earliest day of activities currently loaded
  pending: number; // entries waiting in the outbox
  tables: { [K in TableName]: TableState<K> };
};

const byDesc = (k: string) => (a: Record<string, unknown>, b: Record<string, unknown>) =>
  String(b[k] ?? "").localeCompare(String(a[k] ?? ""));
const byAsc = (k: string) => (a: Record<string, unknown>, b: Record<string, unknown>) =>
  String(a[k] ?? "").localeCompare(String(b[k] ?? ""));

const SORTERS: { [K in TableName]: (a: Row<K>, b: Row<K>) => number } = {
  households: byAsc("created_at") as never,
  household_members: byAsc("created_at") as never,
  pets: byAsc("created_at") as never,
  activities: byDesc("occurred_at") as never,
  training_sessions: byDesc("occurred_at") as never,
  training_skills: ((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)) as SorterFor<"training_skills">,
  socialisation_experiences: ((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)) as SorterFor<"socialisation_experiences">,
  weight_records: ((a, b) => a.measured_on.localeCompare(b.measured_on) || a.created_at.localeCompare(b.created_at)) as SorterFor<"weight_records">,
  memories: ((a, b) => b.taken_on.localeCompare(a.taken_on) || b.created_at.localeCompare(a.created_at)) as SorterFor<"memories">,
  reminders: byAsc("due_at") as never,
};
type SorterFor<K extends TableName> = (a: Row<K>, b: Row<K>) => number;

function emptyTables(): State["tables"] {
  const t = {} as State["tables"];
  for (const name of TABLES) (t as Record<string, TableState<TableName>>)[name] = { byId: new Map(), list: [] };
  return t;
}

let state: State = {
  status: "idle",
  error: null,
  fromCache: false,
  connection: "connecting",
  loadedFromDay: null,
  pending: 0,
  tables: emptyTables(),
};

const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
  scheduleSnapshot();
}
function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  emit();
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function getState() {
  return state;
}

function setTable<K extends TableName>(name: K, rows: Row<K>[], merge = false) {
  const byId = merge ? new Map(state.tables[name].byId) : new Map<string, Row<K>>();
  for (const r of rows) byId.set((r as { id: string }).id, r);
  const list = [...byId.values()].sort(SORTERS[name] as SorterFor<K>);
  state = { ...state, tables: { ...state.tables, [name]: { byId, list } } };
}

// Rows created on this device that the server hasn't confirmed yet. Their timestamps come
// from this device's clock, so the server's copy always wins over them.
const optimisticIds = new Set<string>();

function upsertLocal<K extends TableName>(name: K, row: Row<K>) {
  const id = (row as { id: string }).id;
  const current = state.tables[name].byId.get(id) as (Row<K> & { updated_at?: string }) | undefined;
  if (optimisticIds.has(id)) {
    optimisticIds.delete(id);
  } else if (
    current &&
    "updated_at" in row &&
    current.updated_at &&
    (row as { updated_at: string }).updated_at < current.updated_at
  ) {
    return; // stale echo: an older version arriving after a newer copy
  }
  setTable(name, [row], true);
  emit();
}

function removeLocalRow(name: TableName, id: string) {
  if (!state.tables[name].byId.has(id)) return;
  const byId = new Map(state.tables[name].byId as Map<string, unknown>);
  byId.delete(id);
  const list = (state.tables[name].list as { id: string }[]).filter((r) => r.id !== id);
  state = { ...state, tables: { ...state.tables, [name]: { byId, list } } };
  emit();
}

// ---------------------------------------------------------------------------
// React hooks
// ---------------------------------------------------------------------------
export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

export function useRows<K extends TableName>(name: K): Row<K>[] {
  return useSyncExternalStore(subscribe, () => state.tables[name].list, () => state.tables[name].list) as Row<K>[];
}

export function useRowMap<K extends TableName>(name: K): Map<string, Row<K>> {
  return useSyncExternalStore(subscribe, () => state.tables[name].byId, () => state.tables[name].byId) as Map<string, Row<K>>;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
let ctx: HouseholdContext | null = null;
let channel: RealtimeChannel | null = null;
let everSubscribed = false;
let hiddenAt = 0;
let started = false;

const INITIAL_DAYS = 62;
const PAGE = 1000;

async function fetchAll<K extends TableName>(
  name: K,
  build: (q: ReturnType<ReturnType<typeof sb>["from"]>) => unknown,
): Promise<Row<K>[]> {
  const out: Row<K>[] = [];
  for (let from = 0; ; from += PAGE) {
    const base = sb().from(name);
    const q = (build(base) as { range: (a: number, b: number) => PromiseLike<{ data: Row<K>[] | null; error: unknown }> }).range(
      from,
      from + PAGE - 1,
    );
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function loadEverything() {
  if (!ctx) return;
  const hid = ctx.household.id;
  const fromDay = state.loadedFromDay ?? addDaysKey(todayKey(), -INITIAL_DAYS);
  const fromIso = dayStart(fromDay).toISOString();

  const [households, members, pets, activities, openSleeps, skills, sessions, social, weights, memories, reminders] =
    await Promise.all([
      fetchAll("households", (q) => q.select("*").eq("id", hid)),
      fetchAll("household_members", (q) => q.select("*").eq("household_id", hid).order("created_at")),
      fetchAll("pets", (q) => q.select("*").eq("household_id", hid).order("created_at")),
      fetchAll("activities", (q) =>
        q.select("*").eq("household_id", hid).gte("occurred_at", fromIso).order("occurred_at", { ascending: false }),
      ),
      fetchAll("activities", (q) =>
        q.select("*").eq("household_id", hid).eq("category", "sleep").is("ended_at", null),
      ),
      fetchAll("training_skills", (q) => q.select("*").eq("household_id", hid).order("sort_order")),
      fetchAll("training_sessions", (q) =>
        q.select("*").eq("household_id", hid).order("occurred_at", { ascending: false }),
      ),
      fetchAll("socialisation_experiences", (q) => q.select("*").eq("household_id", hid).order("sort_order")),
      fetchAll("weight_records", (q) => q.select("*").eq("household_id", hid).order("measured_on")),
      fetchAll("memories", (q) => q.select("*").eq("household_id", hid).order("taken_on", { ascending: false })),
      fetchAll("reminders", (q) =>
        q
          .select("*")
          .eq("household_id", hid)
          .or(`completed_at.is.null,completed_at.gte.${dayStart(addDaysKey(todayKey(), -14)).toISOString()}`),
      ),
    ]);

  // Keep any optimistic rows that are still waiting in the outbox.
  const pendingRows = outbox();
  const withPending = <K extends TableName>(name: K, rows: Row<K>[]) => {
    const extra = pendingRows.filter((p) => p.table === name).map((p) => p.row as Row<K>);
    return [...rows, ...extra];
  };

  setTable("households", households);
  setTable("household_members", members);
  setTable("pets", pets);
  setTable("activities", withPending("activities", [...activities, ...openSleeps]));
  setTable("training_skills", skills);
  setTable("training_sessions", withPending("training_sessions", sessions));
  setTable("socialisation_experiences", social);
  setTable("weight_records", withPending("weight_records", weights));
  setTable("memories", memories);
  setTable("reminders", withPending("reminders", reminders));
  setState({ status: "ready", error: null, fromCache: false, loadedFromDay: fromDay });
}

/** Make sure activities from `day` onward are in memory (Daily Log browsing back). */
export async function ensureActivitiesFrom(day: string) {
  if (!ctx || !state.loadedFromDay || day >= state.loadedFromDay) return;
  const hid = ctx.household.id;
  const rows = await fetchAll("activities", (q) =>
    q
      .select("*")
      .eq("household_id", hid)
      .gte("occurred_at", dayStart(day).toISOString())
      .lt("occurred_at", dayStart(state.loadedFromDay!).toISOString()),
  );
  setTable("activities", rows, true);
  setState({ loadedFromDay: day });
}

export async function refresh() {
  try {
    await loadEverything();
    void flushOutbox();
  } catch (e) {
    if (state.status !== "ready") {
      if (!hydrateFromSnapshot()) setState({ status: "error", error: errorMessage(e) });
    }
  }
}

function subscribeRealtime() {
  if (!ctx) return;
  const hid = ctx.household.id;
  if (channel) void sb().removeChannel(channel);
  let ch = sb().channel(`ralph-${hid}`);
  for (const table of TABLES) {
    const filter = table === "households" ? `id=eq.${hid}` : `household_id=eq.${hid}`;
    ch = ch
      .on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, (p) =>
        upsertLocal(table, p.new as Row<typeof table>),
      )
      .on("postgres_changes", { event: "UPDATE", schema: "public", table, filter }, (p) =>
        upsertLocal(table, p.new as Row<typeof table>),
      )
      .on("postgres_changes", { event: "DELETE", schema: "public", table }, (p) => {
        const id = (p.old as { id?: string })?.id;
        if (id) removeLocalRow(table, id);
      });
  }
  // Realtime reports SUBSCRIBED slightly before the database stream is attached. Its
  // "Subscribed to PostgreSQL" system message is the real ready signal: re-sync then, which
  // fills anything that changed between our last load (or a disconnect) and now.
  ch = ch.on("system", {}, (m: { extension?: string; status?: string }) => {
    if (m?.extension === "postgres_changes" && m?.status === "ok") {
      setState({ connection: "live" });
      void refresh();
    }
  });
  channel = ch.subscribe((status) => {
    if (status === "SUBSCRIBED") {
      everSubscribed = true;
    } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      setState({ connection: "offline" });
    }
  });
}

function onVisibility() {
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    flushSnapshotNow();
    return;
  }
  if (hiddenAt && Date.now() - hiddenAt > 15_000) {
    void refresh();
    // iOS suspends sockets in the background; rejoin if the channel died.
    if (!channel || channel.state !== "joined") subscribeRealtime();
  }
  hiddenAt = 0;
}

function onOnline() {
  void refresh();
  if (!channel || channel.state !== "joined") subscribeRealtime();
}

function onOffline() {
  setState({ connection: "offline" });
}

export async function startStore(context: HouseholdContext) {
  if (started && ctx?.household.id === context.household.id) return;
  ctx = context;
  started = true;
  setState({ status: "loading", pending: outbox().length });
  try {
    await loadEverything();
  } catch (e) {
    if (!hydrateFromSnapshot()) setState({ status: "error", error: errorMessage(e) });
  }
  subscribeRealtime();
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.setInterval(() => {
    if (outbox().length) void flushOutbox();
  }, 30_000);
  void flushOutbox();
}

export function stopStore() {
  if (channel) void sb().removeChannel(channel);
  channel = null;
  started = false;
  ctx = null;
  everSubscribed = false;
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("online", onOnline);
  window.removeEventListener("offline", onOffline);
  state = { ...state, status: "idle", tables: emptyTables(), loadedFromDay: null };
  emit();
}

export function currentContext() {
  return ctx;
}

// ---------------------------------------------------------------------------
// Offline snapshot: lets the app open with recent data when there is no signal.
// ---------------------------------------------------------------------------
const SNAPSHOT_KEY = "ralph-snapshot-v1";
let snapTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSnapshot() {
  if (typeof window === "undefined" || state.status !== "ready" || state.fromCache) return;
  if (snapTimer) clearTimeout(snapTimer);
  snapTimer = setTimeout(flushSnapshotNow, 2000);
}

function flushSnapshotNow() {
  if (!ctx || state.status !== "ready" || state.fromCache) return;
  const recent = addDaysKey(todayKey(), -7);
  const recentIso = dayStart(recent).toISOString();
  const snap = {
    household: ctx.household.id,
    savedAt: new Date().toISOString(),
    tables: Object.fromEntries(
      TABLES.map((t) => {
        let rows = state.tables[t].list as { occurred_at?: string }[];
        if (t === "activities" || t === "training_sessions") rows = rows.filter((r) => (r.occurred_at ?? "") >= recentIso);
        return [t, rows];
      }),
    ),
  };
  writeLocal(SNAPSHOT_KEY, snap);
}

function hydrateFromSnapshot(): boolean {
  const snap = readLocal<{ household: string; tables: Record<string, unknown[]> } | null>(SNAPSHOT_KEY, null);
  if (!snap || !ctx || snap.household !== ctx.household.id) return false;
  for (const t of TABLES) setTable(t, (snap.tables[t] ?? []) as Row<typeof t>[]);
  setState({ status: "ready", fromCache: true, connection: "offline", error: null });
  return true;
}

export function clearSnapshot() {
  removeLocal(SNAPSHOT_KEY);
}

// ---------------------------------------------------------------------------
// Outbox: a new entry is never lost because the network dropped.
// Each row has a client-generated UUID, so retries can never create duplicates.
// ---------------------------------------------------------------------------
type OutboxItem = { table: TableName; row: Record<string, unknown>; attempts: number; queuedAt: string; lastError?: string };
const OUTBOX_KEY = "ralph-outbox-v1";

export function outbox(): OutboxItem[] {
  if (typeof window === "undefined") return [];
  return readLocal<OutboxItem[]>(OUTBOX_KEY, []);
}
function saveOutbox(items: OutboxItem[]) {
  writeLocal(OUTBOX_KEY, items);
  if (state.pending !== items.length) setState({ pending: items.length });
}
export function isPending(id: string) {
  return outbox().some((i) => i.row.id === id);
}

let flushing = false;
export async function flushOutbox() {
  if (flushing || typeof window === "undefined") return;
  const items = outbox();
  if (!items.length) return;
  flushing = true;
  try {
    const remaining: OutboxItem[] = [];
    for (const item of items) {
      const { error } = await sb()
        .from(item.table)
        .upsert(item.row, { onConflict: "id", ignoreDuplicates: true });
      if (!error) {
        const { data } = await sb().from(item.table).select("*").eq("id", item.row.id as string).maybeSingle();
        if (data) upsertLocal(item.table, data as Row<typeof item.table>);
      } else {
        remaining.push({ ...item, attempts: item.attempts + 1, lastError: errorMessage(error) });
        if (isNetworkError(error)) {
          // Still offline — keep the rest queued in order and stop for now.
          remaining.push(...items.slice(items.indexOf(item) + 1));
          break;
        }
      }
    }
    saveOutbox(remaining);
  } finally {
    flushing = false;
  }
}

export function discardOutbox() {
  for (const item of outbox()) removeLocalRow(item.table, item.row.id as string);
  saveOutbox([]);
}

// ---------------------------------------------------------------------------
// Mutations (optimistic, reconciled with the server response / realtime echo)
// ---------------------------------------------------------------------------
export type SaveResult = { ok: true; queued?: boolean; id: string } | { ok: false; error: string };

type InsertInput<K extends TableName> = Omit<
  Partial<Row<K>>,
  "household_id" | "created_at" | "created_by" | "updated_at" | "updated_by"
>;

export async function insertRow<K extends TableName>(name: K, input: InsertInput<K>): Promise<SaveResult> {
  if (!ctx) return { ok: false, error: "Not signed in" };
  const now = new Date().toISOString();
  const row = {
    ...input,
    id: (input as { id?: string }).id ?? uuid(),
    household_id: ctx.household.id,
  } as Record<string, unknown>;
  const optimistic = {
    ...row,
    created_at: now,
    updated_at: now,
    created_by: ctx.member.id,
    updated_by: ctx.member.id,
  } as unknown as Row<K>;
  setTable(name, [optimistic], true);
  optimisticIds.add(row.id as string);
  emit();

  const { data, error } = await sb().from(name).insert(row).select("*").single();
  if (!error && data) {
    optimisticIds.delete(row.id as string);
    setTable(name, [data as Row<K>], true);
    emit();
    return { ok: true, id: row.id as string };
  }
  if (isNetworkError(error)) {
    saveOutbox([...outbox(), { table: name, row, attempts: 0, queuedAt: now }]);
    return { ok: true, queued: true, id: row.id as string };
  }
  optimisticIds.delete(row.id as string);
  removeLocalRow(name, row.id as string);
  return { ok: false, error: errorMessage(error) };
}

export async function updateRow<K extends TableName>(
  name: K,
  id: string,
  patch: Partial<Row<K>>,
): Promise<SaveResult> {
  const before = state.tables[name].byId.get(id);
  if (!before) return { ok: false, error: "That entry no longer exists." };

  // Still waiting to sync? Edit the queued copy instead.
  const queued = outbox();
  const qi = queued.findIndex((i) => i.table === name && i.row.id === id);
  if (qi >= 0) {
    queued[qi] = { ...queued[qi], row: { ...queued[qi].row, ...patch } };
    saveOutbox(queued);
    upsertLocal(name, { ...before, ...patch } as Row<K>);
    return { ok: true, queued: true, id };
  }

  // Keep the server's updated_at so realtime echoes compare server time with server time.
  const optimistic = { ...before, ...patch, updated_by: ctx?.member.id ?? null };
  setTable(name, [optimistic as Row<K>], true);
  emit();
  const { data, error } = await sb().from(name).update(patch as never).eq("id", id).select("*").single();
  if (error || !data) {
    setTable(name, [before], true);
    emit();
    return {
      ok: false,
      error: isNetworkError(error) ? "You're offline — changes to existing entries need a connection." : errorMessage(error),
    };
  }
  setTable(name, [data as Row<K>], true);
  emit();
  return { ok: true, id };
}

export async function deleteRow(name: TableName, id: string): Promise<SaveResult> {
  const before = state.tables[name].byId.get(id);
  const queued = outbox();
  const qi = queued.findIndex((i) => i.table === name && i.row.id === id);
  if (qi >= 0) {
    queued.splice(qi, 1);
    saveOutbox(queued);
    removeLocalRow(name, id);
    return { ok: true, id };
  }
  removeLocalRow(name, id);
  const { error } = await sb().from(name).delete().eq("id", id);
  if (error) {
    if (before) upsertLocal(name, before as Row<typeof name>);
    return {
      ok: false,
      error: isNetworkError(error) ? "You're offline — deleting needs a connection." : errorMessage(error),
    };
  }
  return { ok: true, id };
}

/** Put back a row that was just deleted (used by "Undo"). */
export async function restoreRow<K extends TableName>(name: K, row: Row<K>): Promise<SaveResult> {
  const { created_at, created_by, updated_at, updated_by, ...rest } = row as Record<string, unknown>;
  void created_at; void created_by; void updated_at; void updated_by;
  return insertRow(name, rest as InsertInput<K>);
}

export function errorMessage(error: unknown): string {
  if (!error) return "Something went wrong.";
  const e = error as { message?: string; code?: string };
  if (isNetworkError(error)) return "No connection — please try again.";
  if (e.code === "23505") return "That name is already in use.";
  if (e.code === "23514") return "Some details weren't valid — please check and try again.";
  if (e.code === "42501") return "You don't have access to that.";
  return e.message || "Something went wrong.";
}

export function getRow<K extends TableName>(name: K, id: string): Row<K> | undefined {
  return state.tables[name].byId.get(id) as Row<K> | undefined;
}
