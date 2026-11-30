import { appUrl } from "./config";

/** Crockford base32 normalisation (matches ralph_private.normalise_code). */
export function normaliseCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

export function formatCode(code: string): string {
  const c = normaliseCode(code);
  return c.match(/.{1,4}/g)?.join("-") ?? c;
}

export function inviteLink(code: string): string {
  // The code travels in the URL hash, which browsers never send to a server.
  return appUrl(`/join/#${formatCode(code)}`);
}

export function codeFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  const fromHash = window.location.hash.replace(/^#/, "").replace(/^code=/, "");
  const fromQuery = new URLSearchParams(window.location.search).get("code") ?? "";
  const raw = fromHash || fromQuery;
  const code = normaliseCode(decodeURIComponent(raw));
  return code.length === 16 ? code : null;
}

const MESSAGES: Record<string, string> = {
  invalid_code: "That code doesn't match an invitation. Check it and try again.",
  invalid: "That code doesn't match an invitation. Check it and try again.",
  already_used: "This invitation has already been used. Ask for a new one.",
  used: "This invitation has already been used. Ask for a new one.",
  expired: "This invitation has expired. Ask for a new one.",
  revoked: "This invitation was cancelled. Ask for a new one.",
  already_member: "This device is already part of a household.",
  name_taken: "Someone in the household already uses that name.",
  invalid_name: "Please enter a name (up to 40 characters).",
  setup_closed: "Ralph's Pack has already been set up. Ask Shane or Abbie for an invitation.",
  not_a_member: "This device isn't part of the household.",
  member_not_found: "That person isn't in this household.",
  too_many_open_invitations: "There are too many open invitations. Cancel some first.",
  last_device: "You can't remove the last device — nobody would be able to get in.",
  not_found: "That couldn't be found.",
};

export function inviteError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  return MESSAGES[msg] ?? msg;
}
