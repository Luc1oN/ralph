"use client";

import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";
import { SessionProvider } from "@/lib/session";
import { BASE_PATH } from "@/lib/config";
import { watchSystemTheme } from "@/lib/theme";

function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` }).catch(() => {
      /* the app works without it */
    });
  }, []);
  return null;
}

function ThemeWatcher() {
  useEffect(() => watchSystemTheme(), []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <ServiceWorker />
      <ThemeWatcher />
      <Toaster
        position="top-center"
        offset="calc(env(safe-area-inset-top) + 12px)"
        mobileOffset={{ top: "calc(env(safe-area-inset-top) + 10px)" }}
        toastOptions={{
          classNames: {
            toast:
              "!rounded-2xl !border-border !bg-card !text-foreground !shadow-float !font-sans !text-[14px] !gap-3",
            actionButton: "!rounded-xl !bg-primary-soft !text-primary-strong !font-semibold !px-3 !h-8",
            cancelButton: "!rounded-xl !bg-muted !text-foreground !font-medium !px-3 !h-8",
            success: "[&_[data-icon]]:!text-sage",
            error: "[&_[data-icon]]:!text-clay",
          },
        }}
      />
    </SessionProvider>
  );
}
