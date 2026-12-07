import { useSyncExternalStore } from "react";
import { NIGHT_KEY, NIGHT_MAX_MS, PREFS_KEY } from "./theme-boot";
import { readLocal, removeLocal, writeLocal } from "./utils";

// Light or night mode, chosen per phone (Settings → Appearance). "Auto" follows the
// iPhone's own dark mode. On top of that, the app can go dark while Ralph is down for the night,
// so a 3am "Night wee" tap isn't a wall of white. The choice is set as <html data-theme="…">;
// the colours live in app/globals.css.

export type ThemeMode = "auto" | "light" | "dark";
export type ThemePrefs = { mode: ThemeMode; nightDark: boolean };
export type Theme = "light" | "dark";

export const DEFAULT_THEME: ThemePrefs = { mode: "auto", nightDark: true };
export const THEME_COLOR: Record<Theme, string> = { light: "#f4efe7", dark: "#1a1613" };

export function resolveTheme(prefs: ThemePrefs, systemDark: boolean, ralphNight: boolean): Theme {
  if (prefs.nightDark && ralphNight) return "dark";
  if (prefs.mode === "auto") return systemDark ? "dark" : "light";
  return prefs.mode;
}

export function loadThemePrefs(): ThemePrefs {
  return { ...DEFAULT_THEME, ...readLocal<Partial<ThemePrefs>>(PREFS_KEY, {}) };
}

function ralphNight(): boolean {
  const since = readLocal<number>(NIGHT_KEY, 0);
  return since > 0 && Date.now() - since < NIGHT_MAX_MS;
}

function systemDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

const listeners = new Set<() => void>();
let current: Theme = "light";

/** Works out the theme from the saved choice, the phone's setting and Ralph's night, and applies it. */
export function applyTheme() {
  if (typeof document === "undefined") return;
  const theme = resolveTheme(loadThemePrefs(), systemDark(), ralphNight());
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => (m.content = THEME_COLOR[theme]));
  if (theme !== current) {
    current = theme;
    listeners.forEach((l) => l());
  }
}

export function saveThemePrefs(prefs: ThemePrefs) {
  writeLocal(PREFS_KEY, prefs);
  applyTheme();
  listeners.forEach((l) => l());
}

/** Called by the app when Ralph's overnight sleep starts (its start time) or ends (null). */
export function setRalphNight(startIso: string | null) {
  const next = startIso ? Date.parse(startIso) : 0;
  if (readLocal<number>(NIGHT_KEY, 0) === next) return;
  if (next) writeLocal(NIGHT_KEY, next);
  else removeLocal(NIGHT_KEY);
  applyTheme();
}

/** Follows the phone switching between light and dark while the app is open. */
export function watchSystemTheme(): () => void {
  if (typeof window === "undefined") return () => {};
  current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => applyTheme();
  mq.addEventListener("change", onChange);
  // iPhone apps on the Home Screen don't always get the change event after a long sleep.
  document.addEventListener("visibilitychange", onChange);
  applyTheme();
  return () => {
    mq.removeEventListener("change", onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The theme in use now. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => current, () => "light");
}

let prefsCache: { raw: string; prefs: ThemePrefs } | null = null;

/** This phone's saved choice (for Settings). */
export function useThemePrefs(): ThemePrefs {
  return useSyncExternalStore(
    subscribe,
    () => {
      const p = loadThemePrefs();
      const raw = JSON.stringify(p);
      if (prefsCache?.raw !== raw) prefsCache = { raw, prefs: p };
      return prefsCache.prefs;
    },
    () => DEFAULT_THEME,
  );
}
