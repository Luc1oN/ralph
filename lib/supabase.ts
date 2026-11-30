import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";

let client: SupabaseClient | null = null;

/**
 * Browser-only Supabase client. Created lazily so the static build never touches
 * WebSockets or storage. A dedicated storage key keeps RALPH's session separate
 * from any other app that uses the same Supabase project.
 */
export function sb(): SupabaseClient {
  if (typeof window === "undefined") {
    throw new Error("Supabase client is only available in the browser");
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: "ralph-auth",
      },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}

/** True when an error looks like the network, not the server, failed. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!error) return false;
  const e = error as { message?: string; name?: string; code?: string; status?: number };
  const msg = `${e.name ?? ""} ${e.message ?? ""}`.toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("load failed") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("fetch failed") ||
    msg.includes("the internet connection appears to be offline") ||
    msg.includes("timed out") ||
    e.status === 0 ||
    e.code === "" && msg.includes("typeerror")
  );
}
