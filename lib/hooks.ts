"use client";

import { useEffect, useMemo, useState } from "react";
import { useRows } from "./store";
import type { Pet } from "./types";

/** Ralph (the household's first pet). Multi-pet UI is post-MVP. */
export function usePet(): Pet | undefined {
  return useRows("pets")[0];
}

export function useMembers() {
  return useRows("household_members");
}

export function useActiveSkills() {
  const skills = useRows("training_skills");
  return useMemo(() => skills.filter((s) => !s.archived_at), [skills]);
}

/** Re-renders every `ms` so relative times ("12m ago") stay fresh. */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    const onVis = () => document.visibilityState === "visible" && setNow(new Date());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [ms]);
  return now;
}

export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}
