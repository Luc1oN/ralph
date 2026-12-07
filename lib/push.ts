import { FunctionsHttpError } from "@supabase/supabase-js";
import { BASE_PATH } from "./config";
import { sb } from "./supabase";
import { isIOS, isStandalone } from "./utils";

// Phone notifications for reminders (Web Push). The server side is the ralph-push Edge Function and
// the ralph_push_* database functions (supabase/migrations/20261207000100_ralph_push.sql).

/** "install-first": iPhone only allows notifications for apps opened from the Home Screen. */
export type PushSupport = "ok" | "install-first" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const capable = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (isIOS() && !isStandalone()) return "install-first";
  return capable ? "ok" : "unsupported";
}

/** Gives up on a step that never answers (a phone's push service can stall), so Settings can't hang. */
function within<T>(p: PromiseLike<T>, ms: number, what: string): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(what)), ms))]);
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  const reg = await navigator.serviceWorker.getRegistration(`${BASE_PATH}/`);
  if (reg?.active) return reg;
  // Just installed: give the worker a few seconds to start.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
  ]);
}

function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const plain = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(plain + "=".repeat((4 - (plain.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options?.applicationServerKey;
  if (!current) return true;
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

/** Calls the ralph-push function and turns its error replies into readable messages. */
async function callPush<T>(action: "key" | "test"): Promise<T> {
  const { data, error } = await sb().functions.invoke("ralph-push", { body: { action } });
  if (error) {
    const reply = error instanceof FunctionsHttpError ? await error.context.json().catch(() => null) : null;
    throw new Error((reply as { error?: string } | null)?.error ?? "Couldn't reach the notification service. Try again.");
  }
  return data as T;
}

async function save(sub: PushSubscription): Promise<void> {
  const j = sub.toJSON();
  const { error } = await sb().rpc("ralph_push_subscribe", {
    p_endpoint: j.endpoint,
    p_p256dh: j.keys?.p256dh,
    p_auth: j.keys?.auth,
  });
  if (error) throw new Error(error.message);
}

export type PushStatus = {
  /** This device gets reminders. */
  on: boolean;
  permission: NotificationPermission;
  /** Devices in the household that get reminders (this one included). */
  devices: number;
};

/** Where things stand. Also re-saves this device's subscription, so the server stays in step. */
export async function pushStatus(): Promise<PushStatus> {
  const permission = Notification.permission;
  const reg = await within(registration(), 12000, "registration");
  const sub = reg ? await within(reg.pushManager.getSubscription(), 8000, "getSubscription") : null;
  if (permission === "granted" && sub) await save(sub).catch(() => undefined);
  const { data, error } = await within(Promise.resolve(sb().rpc("ralph_push_status", { p_endpoint: sub?.endpoint ?? "" })), 10000, "status");
  if (error) throw new Error(error.message);
  const status = (data ?? {}) as { saved?: boolean; devices?: number };
  return { on: permission === "granted" && Boolean(sub && status.saved), permission, devices: status.devices ?? 0 };
}

/**
 * Asks permission and subscribes. Call it straight from a tap: iPhone only shows the permission
 * prompt in response to one.
 */
export async function turnOnPush(): Promise<"on" | "denied" | "dismissed"> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";
  const reg = await within(registration(), 12000, "registration").catch(() => null);
  if (!reg) throw new Error("The app is still starting. Close it, open it again, and try once more.");
  const { publicKey } = await callPush<{ publicKey: string }>("key");
  const key = fromB64u(publicKey);
  const stalled = "This phone's notification service didn't answer. Try again in a minute.";
  let sub = await within(reg.pushManager.getSubscription(), 8000, stalled);
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await within(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 20000, stalled);
  await save(sub);
  return "on";
}

export async function turnOffPush(): Promise<void> {
  const reg = await registration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return;
  await sb().rpc("ralph_push_unsubscribe", { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

export async function sendTestPush(): Promise<{ sent: number; failed: number }> {
  return callPush<{ sent: number; failed: number }>("test");
}
