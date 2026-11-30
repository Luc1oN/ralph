"use client";

import * as React from "react";
import type { LucideIcon } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { TONES, type LogKind } from "@/lib/domain";
import type { Member } from "@/lib/types";

export function IconChip({
  kind,
  icon: Icon,
  size = "md",
  className,
}: {
  kind: LogKind;
  icon: LucideIcon;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const tone = TONES[kind];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-2xl",
        tone.bg,
        tone.text,
        size === "sm" && "size-8 rounded-xl [&_svg]:size-4",
        size === "md" && "size-11 [&_svg]:size-5",
        size === "lg" && "size-14 rounded-[20px] [&_svg]:size-6",
        className,
      )}
    >
      <Icon strokeWidth={1.8} />
    </span>
  );
}

const MEMBER_TONES = ["bg-member-1", "bg-member-2", "bg-member-3"];

export function memberTone(members: Member[], id: string | null | undefined) {
  const i = members.findIndex((m) => m.id === id);
  return MEMBER_TONES[(i < 0 ? 0 : i) % MEMBER_TONES.length];
}

export function MemberAvatar({
  members,
  memberId,
  size = "sm",
  className,
}: {
  members: Member[];
  memberId: string | null | undefined;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const m = members.find((x) => x.id === memberId);
  return (
    <span
      title={m?.display_name}
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        memberTone(members, memberId),
        size === "xs" && "size-5 text-[10px]",
        size === "sm" && "size-6 text-[11px]",
        size === "md" && "size-9 text-sm",
        size === "lg" && "size-12 text-base",
        className,
      )}
    >
      {initials(m?.display_name)}
    </span>
  );
}

export function ProgressRing({
  value,
  max,
  size = 64,
  stroke = 6,
  color = "var(--primary)",
  children,
}: {
  value: number;
  max: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.2,0.8,0.2,1)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      {Icon && (
        <span className="mb-4 grid size-14 place-items-center rounded-[20px] bg-primary-soft text-primary">
          <Icon className="size-6" strokeWidth={1.7} />
        </span>
      )}
      <p className="font-display text-xl font-semibold">{title}</p>
      {children && <div className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse-soft rounded-2xl bg-muted", className)} />;
}

export function Pill({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", className)}>
      {children}
    </span>
  );
}
