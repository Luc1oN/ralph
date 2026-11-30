export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://tfnlygofikamyoscdrik.supabase.co";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_f72FSioQbY_-p8l-sJgsQw_dXg8S5Vp";
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const MEDIA_BUCKET = "ralph-media";
export const TIMEZONE = "Europe/Dublin";
export const APP_NAME = "RALPH";
export const TAGLINE = "Every little milestone matters.";

/** Absolute URL of a path inside the app (respects the GitHub Pages base path). */
export function appUrl(path: string): string {
  if (typeof window === "undefined") return `${BASE_PATH}${path}`;
  return `${window.location.origin}${BASE_PATH}${path}`;
}
