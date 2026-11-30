"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isNetworkError, sb } from "./supabase";
import { clearSnapshot, startStore, stopStore } from "./store";
import { deviceLabel, readLocal, removeLocal, writeLocal } from "./utils";
import type { HouseholdContext } from "./types";

// ---------------------------------------------------------------------------
// Device session: anonymous Supabase user → household membership (via RPC).
// ---------------------------------------------------------------------------

type Phase = "loading" | "welcome" | "ready" | "error";

type SessionValue = {
  phase: Phase;
  ctx: HouseholdContext | null;
  error: string | null;
  /** Re-check membership (after setup/join). */
  reload: () => Promise<void>;
  /** Make sure this device has an anonymous session (no-op if it already has one). */
  ensureSignedIn: () => Promise<void>;
  /** Forget this device's session entirely. */
  signOut: () => Promise<void>;
  setCtx: (ctx: HouseholdContext) => void;
};

const SessionContext = createContext<SessionValue | null>(null);
const CTX_KEY = "ralph-context-v1";

export function friendlyAuthError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/anonymous sign-ins are disabled/i.test(msg)) {
    return "Guest sign-in isn't switched on in Supabase yet (Authentication → Sign In / Providers → Allow anonymous sign-ins).";
  }
  if (/captcha/i.test(msg)) return "Supabase is asking for a CAPTCHA, which RALPH doesn't use. Switch CAPTCHA off for this project.";
  if (/rate limit/i.test(msg)) return "Too many attempts from this network — wait a few minutes and try again.";
  if (isNetworkError(e)) return "No connection — check your signal and try again.";
  return msg;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [ctx, setCtxState] = useState<HouseholdContext | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setCtx = useCallback((next: HouseholdContext) => {
    writeLocal(CTX_KEY, next);
    setCtxState(next);
    setPhase("ready");
    void startStore(next);
  }, []);

  const reload = useCallback(async () => {
    setError(null);
    const client = sb();
    const { data } = await client.auth.getSession();
    if (!data.session) {
      setCtxState(null);
      setPhase("welcome");
      return;
    }
    const { data: rpc, error: rpcError } = await client.rpc("ralph_context");
    if (rpcError) {
      // Offline at launch: carry on with the last known membership.
      const cached = readLocal<HouseholdContext | null>(CTX_KEY, null);
      if (isNetworkError(rpcError) && cached) {
        setCtx(cached);
        return;
      }
      setError(friendlyAuthError(rpcError));
      setPhase("error");
      return;
    }
    if (!rpc) {
      removeLocal(CTX_KEY);
      setCtxState(null);
      setPhase("welcome");
      return;
    }
    setCtx(rpc as HouseholdContext);
  }, [setCtx]);

  const ensureSignedIn = useCallback(async () => {
    const client = sb();
    const { data } = await client.auth.getSession();
    if (data.session) return;
    const { error: signInError } = await client.auth.signInAnonymously({ options: { data: { device: deviceLabel() } } });
    if (signInError) throw new Error(friendlyAuthError(signInError));
  }, []);

  const signOut = useCallback(async () => {
    stopStore();
    clearSnapshot();
    removeLocal(CTX_KEY);
    await sb().auth.signOut({ scope: "local" });
    setCtxState(null);
    setPhase("welcome");
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo(
    () => ({ phase, ctx, error, reload, ensureSignedIn, signOut, setCtx }),
    [phase, ctx, error, reload, ensureSignedIn, signOut, setCtx],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession must be used inside SessionProvider");
  return v;
}

/** The signed-in household context. Only call inside the ready app. */
export function useCtx(): HouseholdContext {
  const { ctx } = useSession();
  if (!ctx) throw new Error("No household context");
  return ctx;
}
