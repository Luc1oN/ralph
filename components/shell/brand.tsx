import { cn } from "@/lib/utils";
import { BASE_PATH, TAGLINE } from "@/lib/config";

/** RALPH monogram: the app icon (Ralph's face) on a soft rounded tile, so it matches the Home Screen icon.
 *  Callers size it with size-*; any text-* classes they pass are harmless leftovers from the old "R". */
export function Monogram({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "block shrink-0 overflow-hidden rounded-[24%] bg-[#4a2e22] shadow-[0_10px_30px_-12px_rgb(56_33_26/0.8)]",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimiser */}
      <img src={`${BASE_PATH}/icons/icon-192.png`} alt="" width={192} height={192} className="size-full" draggable={false} />
    </span>
  );
}

export function Wordmark({ withTagline = true, className }: { withTagline?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Monogram className="size-10 text-[22px]" />
      <div>
        <p className="font-display text-[22px] font-semibold leading-none tracking-[0.18em]">RALPH</p>
        {withTagline && <p className="mt-1 text-[11px] text-muted-foreground">{TAGLINE}</p>}
      </div>
    </div>
  );
}
