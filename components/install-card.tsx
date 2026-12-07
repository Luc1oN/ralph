"use client";

import { useEffect, useState } from "react";
import { Copy, Download, Share, SquarePlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCode, inviteError } from "@/lib/invite";
import { sb } from "@/lib/supabase";
import { isIOS, isStandalone, readLocal, writeLocal } from "@/lib/utils";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: BIPEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
  });
}

const DISMISS_KEY = "ralph-install-dismissed";

/** Shown in the browser (not the installed app): how to install, plus a code to carry the login across. */
export function InstallCard() {
  const [show, setShow] = useState(false);
  const [ios, setIos] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);

  useEffect(() => {
    const standalone = isStandalone();
    setIos(isIOS());
    setShow(!standalone && !readLocal(DISMISS_KEY, false));
    setCanPrompt(Boolean(deferred));
    const onPrompt = () => setCanPrompt(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!show || (!ios && !canPrompt)) return null;

  async function getCode() {
    setBusy(true);
    const { data, error } = await sb().rpc("ralph_create_invitation", { p_kind: "device", p_ttl_minutes: 30 });
    setBusy(false);
    if (error) return toast.error(inviteError(error));
    setCode((data as { code: string }).code);
  }

  return (
    <Card className="relative overflow-hidden p-5">
      <button
        type="button"
        aria-label="Dismiss"
        className="absolute right-3 top-3 grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted"
        onClick={() => {
          writeLocal(DISMISS_KEY, true);
          setShow(false);
        }}
      >
        <X className="size-4" />
      </button>
      <p className="pr-8 font-display text-xl font-semibold">Put RALPH on your Home Screen</p>
      {ios ? (
        <>
          <ol className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-2">
              <span className="grid size-6 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">1</span>
              Tap <Share className="size-4 text-foreground" /> Share in Safari
            </li>
            <li className="flex items-center gap-2">
              <span className="grid size-6 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">2</span>
              Choose <SquarePlus className="size-4 text-foreground" /> Add to Home Screen
            </li>
            <li className="flex items-start gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">3</span>
              <span>Open it. If it asks you to join, tap “I have an invitation code” and enter the code below.</span>
            </li>
          </ol>
          {code ? (
            <div className="mt-4 rounded-2xl bg-primary-soft px-4 py-3 text-center">
              <p className="text-xs text-muted-foreground">Your code for the installed app · valid 30 minutes</p>
              <p className="mt-1 font-mono text-xl font-semibold tracking-[0.1em] text-primary-strong">{formatCode(code)}</p>
              <button
                type="button"
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary"
                onClick={() => void navigator.clipboard?.writeText(formatCode(code)).then(() => toast.success("Code copied"))}
              >
                <Copy className="size-3.5" /> Copy
              </button>
            </div>
          ) : (
            <Button variant="secondary" className="mt-4 w-full" loading={busy} onClick={() => void getCode()}>
              Get my code for the installed app
            </Button>
          )}
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">Install it as an app for one-tap access.</p>
          <Button
            className="mt-4 w-full"
            onClick={async () => {
              if (!deferred) return;
              await deferred.prompt();
              deferred = null;
              setShow(false);
            }}
          >
            <Download /> Install RALPH
          </Button>
        </>
      )}
    </Card>
  );
}
