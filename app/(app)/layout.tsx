"use client";

import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { ErrorScreen, Splash, Welcome } from "@/components/shell/onboarding";
import { LogSheetProvider } from "@/components/log/log-sheet";
import { useSession } from "@/lib/session";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { phase, error, reload } = useSession();
  if (phase === "loading") return <Splash />;
  if (phase === "welcome") return <Welcome />;
  if (phase === "error") return <ErrorScreen message={error} onRetry={() => void reload()} />;
  return (
    <LogSheetProvider>
      <AppShell>{children}</AppShell>
    </LogSheetProvider>
  );
}
