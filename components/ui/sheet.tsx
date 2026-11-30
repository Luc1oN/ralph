"use client";

import * as React from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

type SheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  /** Don't let a drag or outside tap close it (e.g. while saving). */
  locked?: boolean;
};

/** iOS-style bottom sheet. Centred card on wide screens. */
export function Sheet({ open, onOpenChange, title, description, children, footer, className, locked }: SheetProps) {
  return (
    <Drawer.Root
      open={open}
      onOpenChange={(o) => {
        if (!o && locked) return;
        onOpenChange(o);
      }}
      repositionInputs={false}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-[rgb(52_43_34/0.32)] backdrop-blur-[2px]" />
        <Drawer.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[28px] bg-background outline-none",
            "md:bottom-6 md:rounded-[28px] md:shadow-float",
            className,
          )}
          aria-describedby={undefined}
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-border md:hidden" />
          <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4">
            <div className="min-w-0">
              <Drawer.Title className="font-display text-[24px] font-semibold leading-tight">{title}</Drawer.Title>
              {description && <Drawer.Description className="mt-1 text-sm text-muted-foreground">{description}</Drawer.Description>}
            </div>
            <button
              type="button"
              onClick={() => !locked && onOpenChange(false)}
              className="press -mr-1 grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground"
              aria-label="Close"
            >
              <X className="size-[18px]" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-2">{children}</div>
          {footer && (
            <div className="shrink-0 border-t border-border/70 bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
              {footer}
            </div>
          )}
          {!footer && <div className="pb-[env(safe-area-inset-bottom)]" />}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
