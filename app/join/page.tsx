"use client";

import { useEffect, useState } from "react";
import { JoinFlow, Splash } from "@/components/shell/onboarding";
import { codeFromLocation } from "@/lib/invite";
import { useSession } from "@/lib/session";

export default function JoinPage() {
  const { phase } = useSession();
  const [code, setCode] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setCode(codeFromLocation());
  }, []);
  if (phase === "loading" || code === undefined) return <Splash />;
  return <JoinFlow initialCode={code} />;
}
