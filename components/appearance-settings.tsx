"use client";

import { Moon, Sun, SunMoon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Segmented, ToggleRow } from "@/components/ui/chips";
import { saveThemePrefs, useTheme, useThemePrefs, type ThemeMode } from "@/lib/theme";

const MODES: { value: ThemeMode; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Settings → Appearance: light or night mode for this phone. */
export function AppearanceSettings() {
  const prefs = useThemePrefs();
  const theme = useTheme();
  const Icon = prefs.mode === "auto" ? SunMoon : theme === "dark" ? Moon : Sun;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary-soft text-primary">
          <Icon className="size-4" />
        </span>
        <p className="text-[13px] text-muted-foreground">
          {prefs.mode === "auto"
            ? "Auto follows your phone's light or dark mode."
            : prefs.mode === "dark"
              ? "Always dark on this phone."
              : "Always light on this phone."}
        </p>
      </div>
      <Segmented options={MODES} value={prefs.mode} onChange={(mode) => saveThemePrefs({ ...prefs, mode })} />
      <ToggleRow
        label="Dark while he's asleep"
        description="Goes dark when his night sleep starts and back when he wakes (not for naps), so 3am wee trips are easy on the eyes."
        checked={prefs.nightDark}
        onChange={(nightDark) => saveThemePrefs({ ...prefs, nightDark })}
      />
      <p className="text-xs text-muted-foreground">Only this phone. Everyone else keeps their own setting.</p>
    </Card>
  );
}
