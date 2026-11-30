import { readLocal, writeLocal } from "./utils";

// Remembers the last choices per form on this device, so the common case is "open → Save".
const KEY = "ralph-prefs-v1";

export function loadPrefs<T extends object>(form: string): Partial<T> {
  const all = readLocal<Record<string, object>>(KEY, {});
  return (all[form] ?? {}) as Partial<T>;
}

export function savePrefs(form: string, values: object) {
  const all = readLocal<Record<string, object>>(KEY, {});
  all[form] = values;
  writeLocal(KEY, all);
}
