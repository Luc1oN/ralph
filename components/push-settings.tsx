"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { pushStatus, pushSupport, sendTestPush, turnOffPush, turnOnPush, type PushStatus, type PushSupport } from "@/lib/push";
import { cn } from "@/lib/utils";

/** Settings card: turn reminder notifications on for this phone, test them, or turn them off. */
export function PushSettings() {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState<null | "on" | "off" | "test">(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await pushStatus());
      setFailed(false);
    } catch {
      setStatus({ on: false, permission: Notification.permission, devices: 0 });
      setFailed(true);
    }
  }, []);

  const retry = () => {
    setStatus(null);
    void refresh();
  };

  useEffect(() => {
    const s = pushSupport();
    setSupport(s);
    if (s === "ok") void refresh();
  }, [refresh]);

  const turnOn = () => {
    setBusy("on");
    // No await before this: iPhone only shows the permission prompt straight from a tap.
    turnOnPush()
      .then((r) => {
        if (r === "on") toast.success("Notifications are on for this phone");
        else if (r === "denied") toast.error("Notifications are blocked for RALPH in your phone's settings");
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => {
        setBusy(null);
        void refresh();
      });
  };

  const turnOff = async () => {
    setBusy("off");
    try {
      await turnOffPush();
      toast.success("Notifications are off for this phone");
    } catch {
      toast.error("Couldn't turn them off. Try again.");
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const r = await sendTestPush();
      if (r.sent) toast.success("Test sent. It should arrive in a few seconds.");
      else toast.error("The notification service didn't accept it. Turn notifications off and on, then try again.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const on = status?.on ?? false;
  const others = Math.max(0, (status?.devices ?? 0) - (on ? 1 : 0));

  let text: string;
  if (support === null || (support === "ok" && status === null)) text = "Checking…";
  else if (support === "install-first")
    text = "iPhone only sends notifications to the Home Screen app. Open RALPH from your Home Screen and turn them on there.";
  else if (support === "unsupported") text = "This browser can't show notifications.";
  else if (failed) text = "Couldn't check notifications on this phone just now.";
  else if (status?.permission === "denied")
    text = "Notifications are blocked. Turn them on in your phone's Settings → Notifications → RALPH, then come back here.";
  else if (on)
    text = `Reminders alert this phone at their due time, even when RALPH is closed.${
      others ? ` ${others} other ${others === 1 ? "device gets" : "devices get"} them too.` : ""
    }`;
  else text = "Get an alert on this phone when a reminder is due, even when RALPH is closed.";

  const Icon = on ? BellRing : status?.permission === "denied" || support === "unsupported" ? BellOff : Bell;

  return (
    <Card className="p-2">
      <div className="flex items-start gap-3 rounded-2xl px-3 py-3">
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-full",
            on ? "bg-sage-soft text-sage" : "bg-muted text-muted-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold">{on ? "Notifications are on" : "Phone notifications"}</p>
          <p className="mt-0.5 text-[14px] leading-relaxed text-muted-foreground">{text}</p>
          {support === "ok" && status && status.permission !== "denied" && (
            <div className="mt-3 flex flex-wrap gap-2">
              {failed ? (
                <Button size="sm" variant="secondary" onClick={retry}>
                  Try again
                </Button>
              ) : on ? (
                <>
                  <Button size="sm" variant="secondary" loading={busy === "test"} disabled={busy !== null} onClick={() => void test()}>
                    Send a test
                  </Button>
                  <Button size="sm" variant="ghost" loading={busy === "off"} disabled={busy !== null} onClick={() => void turnOff()}>
                    Turn off
                  </Button>
                </>
              ) : (
                <Button size="sm" loading={busy === "on"} disabled={busy !== null} onClick={turnOn}>
                  Turn on
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
