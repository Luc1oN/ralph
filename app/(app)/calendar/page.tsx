"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// The Calendar now sits at the top of the Daily Log. Old links, bookmarks and reminder alerts
// (which open "calendar/") still land here and are sent on.
export default function CalendarRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/log/"), [router]);
  return null;
}
