"use client";

import { useMemo, useState } from "react";
import { Camera, Images, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/card";
import { FilterChips } from "@/components/ui/chips";
import { EmptyState } from "@/components/ui/misc";
import { StorageImage } from "@/components/storage-image";
import { useLogSheet } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import { MEMORY_CATEGORIES, feedFromMemory, labelOf } from "@/lib/domain";
import { useMembers } from "@/lib/hooks";
import { useRows } from "@/lib/store";
import { fmtDayMonth, fmtMonthYear } from "@/lib/time";
import { plural } from "@/lib/utils";
import type { Memory } from "@/lib/types";

type Filter = "all" | "milestones" | Memory["category"];

export default function MemoriesPage() {
  const memories = useRows("memories");
  const members = useMembers();
  const { open } = useLogSheet();
  const [filter, setFilter] = useState<Filter>("all");

  const options = useMemo(() => {
    const used = new Set(memories.map((m) => m.category));
    return [
      { value: "all" as Filter, label: "All" },
      { value: "milestones" as Filter, label: "Milestones" },
      ...MEMORY_CATEGORIES.filter((c) => used.has(c.value)).map((c) => ({ value: c.value as Filter, label: c.label })),
    ];
  }, [memories]);

  const groups = useMemo(() => {
    const shown = memories.filter((m) =>
      filter === "all" ? true : filter === "milestones" ? m.is_milestone : m.category === filter,
    );
    const map = new Map<string, Memory[]>();
    for (const m of shown) {
      const k = m.taken_on.slice(0, 7);
      map.set(k, [...(map.get(k) ?? []), m]);
    }
    return [...map.entries()];
  }, [memories, filter]);

  return (
    <div>
      <PageTitle
        title="Memories"
        subtitle={memories.length ? plural(memories.length, "moment") + " kept" : "Ralph's photo journal"}
        action={
          <div className="flex items-center gap-2">
            <Button size="icon" aria-label="Add a memory" onClick={() => open({ kind: "memory" })}>
              <Camera />
            </Button>
            <SettingsButton />
          </div>
        }
      />

      {memories.length > 0 && <FilterChips options={options} value={filter} onChange={setFilter} className="mb-5" />}

      {!memories.length ? (
        <div className="rounded-[28px] bg-card shadow-card">
          <EmptyState
            icon={Images}
            title="Start Ralph's album"
            action={
              <Button onClick={() => open({ kind: "memory" })}>
                <Camera /> Add the first photo
              </Button>
            }
          >
            Photos, captions and milestones from both of you, kept privately in one place.
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(([month, items]) => (
            <section key={month}>
              <h2 className="mb-3 px-1 font-display text-xl font-semibold">{fmtMonthYear(`${month}-01`)}</h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {items.map((m, i) => (
                  <MemoryTile
                    key={m.id}
                    memory={m}
                    wide={i === 0 && items.length > 2 && Boolean(m.photo_path)}
                    who={members.find((x) => x.id === m.created_by)?.display_name}
                    onOpen={() => open({ kind: "detail", entry: feedFromMemory(m) })}
                  />
                ))}
              </div>
            </section>
          ))}
          {!groups.length && <p className="py-10 text-center text-sm text-muted-foreground">Nothing in this category yet.</p>}
        </div>
      )}
    </div>
  );
}

function MemoryTile({ memory: m, wide, who, onOpen }: { memory: Memory; wide: boolean; who?: string; onOpen: () => void }) {
  const title = m.is_milestone ? m.milestone_title : m.caption;
  if (!m.photo_path) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="press flex aspect-square flex-col justify-between rounded-3xl bg-gradient-to-br from-secondary-soft to-card p-4 text-left shadow-card"
      >
        {m.is_milestone ? <Sparkles className="size-5 text-primary" /> : <span />}
        <span>
          <span className="line-clamp-4 font-display text-[17px] font-medium italic leading-snug">{title}</span>
          <span className="mt-2 block text-xs text-muted-foreground">
            {fmtDayMonth(m.taken_on)}
            {who ? ` · ${who}` : ""}
          </span>
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`press group relative overflow-hidden rounded-3xl shadow-card ${wide ? "col-span-2 aspect-[16/10]" : "aspect-square"}`}
    >
      <StorageImage path={m.photo_path} thumb={!wide} className="absolute inset-0 size-full" imgClassName="transition-transform duration-700 group-hover:scale-[1.03]" />
      <span className="absolute inset-0 bg-gradient-to-t from-[rgb(40_32_24/0.7)] via-transparent to-transparent" />
      {m.is_milestone && (
        <span className="glass absolute left-3 top-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-primary-strong">
          <Sparkles className="size-3" /> Milestone
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 p-3 text-left text-white">
        {title && <span className="line-clamp-2 text-[13px] font-medium leading-snug">{title}</span>}
        <span className="mt-0.5 block text-[11px] text-white/75">
          {fmtDayMonth(m.taken_on)} · {labelOf(MEMORY_CATEGORIES, m.category)}
        </span>
      </span>
    </button>
  );
}
