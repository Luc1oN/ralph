import { cn } from "@/lib/utils";
import { TAGLINE } from "@/lib/config";

/** RALPH monogram: a soft rounded tile with a serif R. Matches the app icon. */
export function Monogram({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "grid place-items-center rounded-[30%] bg-gradient-to-br from-[#9a775a] to-[#7f6047] font-display font-semibold text-white shadow-[0_10px_30px_-12px_rgb(127_96_71/0.8)]",
        className,
      )}
    >
      R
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
