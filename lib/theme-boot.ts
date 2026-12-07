// The part of lib/theme.ts that the root layout needs. Kept apart because the layout is built on
// the server, which can't load React hooks.

export const PREFS_KEY = "ralph-theme-v1";
/** When Ralph's current night started (ms), kept so the app opens dark straight away at 3am. */
export const NIGHT_KEY = "ralph-night-v1";
/** A night older than this is stale (the app was closed and nobody logged the wake-up here). */
export const NIGHT_MAX_MS = 14 * 3_600_000;

/**
 * Runs in <head> before the page draws, so night mode never flashes white. Same rules as
 * resolveTheme() in lib/theme.ts, written out because it can't import anything.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var p=JSON.parse(localStorage.getItem("${PREFS_KEY}")||"{}");var m=p.mode||"auto";var n=JSON.parse(localStorage.getItem("${NIGHT_KEY}")||"0");var night=p.nightDark!==false&&n>0&&Date.now()-n<${NIGHT_MAX_MS};var d=night||m==="dark"||(m==="auto"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;
