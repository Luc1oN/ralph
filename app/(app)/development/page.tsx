"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, Droplets, GraduationCap, Moon, Plus, Sparkles, Sprout } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, PageTitle, SectionHeader } from "@/components/ui/card";
import { ChoiceChips, Segmented } from "@/components/ui/chips";
import { Field, FormError, Input, Textarea } from "@/components/ui/field";
import { EmptyState, IconChip, MemberAvatar, Pill } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { StorageImage } from "@/components/storage-image";
import { useLogSheet } from "@/components/log/log-sheet";
import { SettingsButton } from "@/components/shell/app-shell";
import {
  SKILL_STATUSES,
  SOCIAL_STATUSES,
  SUCCESS_LEVELS,
  feedFromMemory,
  feedFromSession,
  skillStatusLabel,
  socialStatusMeta,
} from "@/lib/domain";
import { useActiveSkills, useMembers, useNow, usePet } from "@/lib/hooks";
import { accidentFreeStreak, crateStats, dailyStats, pct, summarise } from "@/lib/stats";
import { insertRow, updateRow, useRows } from "@/lib/store";
import { addDaysKey, ago, clampDay, dayKey, dayStart, fmtDate, fmtDayShort, fmtWeekday, relativeDayLabel, todayKey } from "@/lib/time";
import { cn, plural } from "@/lib/utils";
import type { Member, SkillStatus, SocialStatus, Socialisation, TrainingSession, TrainingSkill } from "@/lib/types";

type Tab = "training" | "social" | "milestones";

export default function DevelopmentPage() {
  const [tab, setTab] = useState<Tab>("training");
  // Home's socialisation card links straight to its tab (/development/?tab=social).
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "training" || t === "social" || t === "milestones") setTab(t);
  }, []);
  return (
    <div>
      <PageTitle title="Development" subtitle="How Ralph is growing" action={<SettingsButton />} />
      <Segmented
        className="mb-6"
        value={tab}
        onChange={setTab}
        options={[
          { value: "training", label: "Training" },
          { value: "social", label: "Socialisation" },
          { value: "milestones", label: "Milestones" },
        ]}
      />
      {tab === "training" && <TrainingTab />}
      {tab === "social" && <SocialTab />}
      {tab === "milestones" && <MilestonesTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Training: toilet + crate progress from real logs, then the skill tracker
// ---------------------------------------------------------------------------
function StatusSteps({ status }: { status: SkillStatus }) {
  const step = SKILL_STATUSES.find((s) => s.value === status)?.step ?? 0;
  return (
    <div className="flex gap-1" aria-label={skillStatusLabel(status)}>
      {[1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={cn("h-1.5 flex-1 rounded-full", i <= step ? (step === 4 ? "bg-sage" : "bg-primary") : "bg-muted")}
        />
      ))}
    </div>
  );
}

function TrainingTab() {
  const now = useNow(60_000);
  const today = todayKey(now);
  const activities = useRows("activities");
  const sessions = useRows("training_sessions");
  const skills = useActiveSkills();
  const [skillId, setSkillId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { open } = useLogSheet();

  const week = useMemo(() => dailyStats(addDaysKey(today, -6), today, activities, sessions, now), [today, activities, sessions, now]);
  const weekSummary = summarise(week);
  const prevSummary = useMemo(
    () => summarise(dailyStats(addDaysKey(today, -13), addDaysKey(today, -7), activities, sessions, now)),
    [today, activities, sessions, now],
  );
  const streak = accidentFreeStreak(activities, today);
  const crate = useMemo(() => crateStats(activities, dayStart(addDaysKey(today, -13)).toISOString()), [activities, today]);

  const bySkill = useMemo(() => {
    const m = new Map<string, { count: number; last?: string; avg: number }>();
    for (const s of sessions) {
      const v = m.get(s.skill_id) ?? { count: 0, last: undefined, avg: 0 };
      v.avg = (v.avg * v.count + s.success) / (v.count + 1);
      v.count += 1;
      if (!v.last || s.occurred_at > v.last) v.last = s.occurred_at;
      m.set(s.skill_id, v);
    }
    return m;
  }, [sessions]);

  const trend =
    weekSummary.successRate != null && prevSummary.successRate != null
      ? Math.round((weekSummary.successRate - prevSummary.successRate) * 100)
      : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <IconChip kind="toilet" icon={Droplets} size="sm" />
            <p className="font-semibold">Toilet training</p>
          </div>
          {weekSummary.toiletTotal ? (
            <>
              <div className="mt-4 flex items-end gap-3">
                <p className="font-display text-4xl font-semibold tabular">{pct(weekSummary.successRate)}</p>
                <p className="pb-1.5 text-sm text-muted-foreground">outside or on the pad, last 7 days</p>
              </div>
              <div className="mt-4 flex h-14 items-end gap-1.5">
                {week.map((d) => {
                  const total = d.toiletTotal || 1;
                  return (
                    <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
                      <div className="flex h-10 w-full flex-col-reverse overflow-hidden rounded-md bg-muted">
                        <div className="bg-toilet" style={{ height: `${(d.successes / total) * 100}%` }} />
                        <div className="bg-clay" style={{ height: `${(d.accidents / total) * 100}%` }} />
                      </div>
                      <span className="text-[10px] text-muted-foreground">{fmtWeekday(d.day).slice(0, 2)}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                {streak ? `${plural(streak, "day")} accident-free` : "No accident-free streak yet"}
                {trend !== null && trend !== 0 ? ` · ${trend > 0 ? "up" : "down"} ${Math.abs(trend)} pts on the week before` : ""}
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Log toilet trips and his success rate will appear here.</p>
          )}
        </Card>
        <Card className="p-5">
          <div className="flex items-center gap-2">
            <IconChip kind="sleep" icon={Moon} size="sm" />
            <p className="font-semibold">Crate training</p>
          </div>
          {crate.crateSleeps ? (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div>
                <p className="font-display text-3xl font-semibold tabular">{crate.crateSleeps}</p>
                <p className="text-xs text-muted-foreground">crate sleeps (14 days)</p>
              </div>
              <div>
                <p className="font-display text-3xl font-semibold tabular">
                  {crate.settledKnown ? pct(crate.settled / crate.settledKnown) : "–"}
                </p>
                <p className="text-xs text-muted-foreground">settled himself</p>
              </div>
              <div>
                <p className="font-display text-3xl font-semibold tabular">
                  {crate.whiningKnown ? pct(crate.quiet / crate.whiningKnown) : "–"}
                </p>
                <p className="text-xs text-muted-foreground">without whining</p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Log sleeps in the crate to track how he settles.</p>
          )}
        </Card>
      </div>

      <section>
        <SectionHeader
          title="Skills"
          action={
            <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
              <Plus className="size-4" /> Add skill
            </button>
          }
        />
        <div className="grid gap-3 md:grid-cols-2">
          {skills.map((s) => {
            const st = bySkill.get(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSkillId(s.id)}
                className="press rounded-3xl bg-card p-4 text-left shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[16px] font-semibold">{s.name}</p>
                  <Pill className={s.status === "mastered" ? "bg-sage-soft text-training" : s.status === "not_started" ? "bg-muted text-muted-foreground" : "bg-primary-soft text-primary-strong"}>
                    {skillStatusLabel(s.status)}
                  </Pill>
                </div>
                <div className="my-3">
                  <StatusSteps status={s.status} />
                </div>
                <p className="text-[13px] text-muted-foreground">
                  {st ? `${plural(st.count, "session")} · last ${ago(st.last!, now)}` : "Not practised yet"}
                </p>
              </button>
            );
          })}
        </div>
        <Button variant="secondary" className="mt-4 w-full" onClick={() => open({ kind: "training" })}>
          <GraduationCap /> Log a training session
        </Button>
      </section>

      <SkillSheet skillId={skillId} onClose={() => setSkillId(null)} />
      <AddNamedSheet
        open={adding}
        onOpenChange={setAdding}
        title="New skill"
        placeholder="e.g. Paw, Settle on mat, Wait at door"
        onSave={async (name, description) => {
          const pet = skills[0]?.pet_id;
          if (!pet) return "Ralph's profile isn't loaded yet.";
          const res = await insertRow("training_skills", {
            pet_id: pet,
            name,
            description,
            status: "not_started",
            sort_order: (skills.at(-1)?.sort_order ?? 0) + 10,
            is_default: false,
          });
          return res.ok ? null : res.error;
        }}
      />
    </div>
  );
}

function SkillSheet({ skillId, onClose }: { skillId: string | null; onClose: () => void }) {
  const skills = useRows("training_skills");
  const sessions = useRows("training_sessions");
  const members = useMembers();
  const { open } = useLogSheet();
  const skill = skills.find((s) => s.id === skillId);
  return (
    <Sheet open={Boolean(skill)} onOpenChange={(o) => !o && onClose()} title={skill?.name ?? ""} description={skill?.description ?? undefined}>
      {skill && (
        <SkillEditor
          key={skill.id + skill.updated_at}
          skill={skill}
          sessions={sessions.filter((s) => s.skill_id === skill.id)}
          onLog={() => {
            onClose();
            setTimeout(() => open({ kind: "training", skillId: skill.id }), 180);
          }}
          onOpenSession={(entry) => {
            onClose();
            setTimeout(() => open({ kind: "detail", entry }), 180);
          }}
          members={members}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function SkillEditor({
  skill,
  sessions,
  onLog,
  onOpenSession,
  members,
  onClose,
}: {
  skill: TrainingSkill;
  sessions: TrainingSession[];
  onLog: () => void;
  onOpenSession: (e: ReturnType<typeof feedFromSession>) => void;
  members: Member[];
  onClose: () => void;
}) {
  const [status, setStatus] = useState<SkillStatus>(skill.status);
  const [introduced, setIntroduced] = useState(skill.introduced_on ?? "");
  const [notes, setNotes] = useState(skill.notes ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = status !== skill.status || (introduced || null) !== skill.introduced_on || (notes.trim() || null) !== skill.notes;
  const avg = sessions.length ? sessions.reduce((n, s) => n + s.success, 0) / sessions.length : null;
  const skillMap = new Map([[skill.id, skill]]);

  async function save() {
    setSaving(true);
    const res = await updateRow("training_skills", skill.id, {
      status,
      introduced_on: introduced || (status !== "not_started" ? todayKey() : null),
      notes: notes.trim() || null,
    });
    setSaving(false);
    if (!res.ok) toast.error(res.error);
    else toast.success(`${skill.name} updated`);
  }

  return (
    <div>
      <Field label="Progress">
        <ChoiceChips
          size="sm"
          options={SKILL_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
          value={status}
          onChange={(v) => v && setStatus(v)}
        />
      </Field>
      <div className="mb-5 grid grid-cols-3 gap-2 rounded-3xl bg-card p-4 text-center shadow-card">
        <div>
          <p className="font-display text-2xl font-semibold tabular">{sessions.length}</p>
          <p className="text-xs text-muted-foreground">sessions</p>
        </div>
        <div>
          <p className="font-display text-lg font-semibold">{sessions[0] ? fmtDayShort(dayKey(sessions[0].occurred_at)) : "–"}</p>
          <p className="text-xs text-muted-foreground">last practised</p>
        </div>
        <div>
          <p className="font-display text-lg font-semibold">{avg ? SUCCESS_LEVELS[Math.round(avg) - 1]?.label : "–"}</p>
          <p className="text-xs text-muted-foreground">typical result</p>
        </div>
      </div>
      <Field label="Introduced on">
        <Input type="date" value={introduced} max={todayKey()} onChange={(e) => setIntroduced(clampDay(e.target.value, todayKey()))} />
      </Field>
      <Field label="Notes">
        <Textarea value={notes} placeholder="Cues you use, what works, what doesn't…" onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {dirty && (
        <Button className="mb-5 w-full" loading={saving} onClick={() => void save()}>
          Save changes
        </Button>
      )}
      <Button variant="secondary" className="mb-6 w-full" onClick={onLog}>
        <GraduationCap /> Log a session
      </Button>

      <p className="mb-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">History</p>
      {sessions.length ? (
        <div className="rounded-3xl bg-card p-2 shadow-card">
          {sessions.slice(0, 30).map((s) => {
            const e = feedFromSession(s, skillMap);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onOpenSession(e)}
                className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-muted/60"
              >
                <MemberAvatar members={members} memberId={s.created_by} size="sm" />
                <span className="flex-1 text-sm">
                  <span className="font-medium">{SUCCESS_LEVELS.find((x) => x.value === s.success)?.label}</span>
                  {s.duration_min ? <span className="text-muted-foreground"> · {s.duration_min} min</span> : null}
                  {s.notes ? <span className="block truncate text-xs text-muted-foreground">{s.notes}</span> : null}
                </span>
                <span className="text-xs text-muted-foreground">{fmtDate(dayKey(s.occurred_at))}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No sessions yet.</p>
      )}
      <button
        type="button"
        className="mt-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-clay"
        onClick={async () => {
          const res = await updateRow("training_skills", skill.id, { archived_at: new Date().toISOString() });
          if (res.ok) {
            onClose();
            toast(`${skill.name} archived`, {
              action: { label: "Undo", onClick: () => void updateRow("training_skills", skill.id, { archived_at: null }) },
            });
          } else toast.error(res.error);
        }}
      >
        <Archive className="size-4" /> Archive this skill
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Socialisation checklist
// ---------------------------------------------------------------------------
function SocialTab() {
  const items = useRows("socialisation_experiences");
  const pet = usePet();
  const [editing, setEditing] = useState<Socialisation | null>(null);
  const [adding, setAdding] = useState(false);
  const introduced = items.filter((i) => i.status !== "not_introduced").length;
  const comfortable = items.filter((i) => i.status === "comfortable").length;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex items-center gap-2">
          <IconChip kind="training" icon={Sprout} size="sm" />
          <p className="font-semibold">Socialisation</p>
        </div>
        <div className="mt-4 flex items-end gap-6">
          <div>
            <p className="font-display text-4xl font-semibold tabular">
              {introduced}
              <span className="text-xl text-muted-foreground">/{items.length}</span>
            </p>
            <p className="text-xs text-muted-foreground">introduced</p>
          </div>
          <div>
            <p className="font-display text-4xl font-semibold tabular text-sage">{comfortable}</p>
            <p className="text-xs text-muted-foreground">comfortable</p>
          </div>
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
          <div className="bg-sage transition-all" style={{ width: `${items.length ? (comfortable / items.length) * 100 : 0}%` }} />
          <div className="bg-secondary transition-all" style={{ width: `${items.length ? ((introduced - comfortable) / items.length) * 100 : 0}%` }} />
        </div>
      </Card>

      <section>
        <SectionHeader
          title="Experiences"
          action={
            <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
              <Plus className="size-4" /> Add
            </button>
          }
        />
        <Card className="p-2">
          {items.map((i) => {
            const meta = socialStatusMeta(i.status);
            return (
              <button
                key={i.id}
                type="button"
                onClick={() => setEditing(i)}
                className="press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left hover:bg-muted/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{i.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {i.last_exposed_on ? `Last noted ${lastNotedDay(i.last_exposed_on)}` : i.description}
                  </span>
                </span>
                <Pill className={meta.tone}>{meta.label}</Pill>
              </button>
            );
          })}
        </Card>
      </section>

      <Sheet open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} title={editing?.name ?? ""} description={editing?.description ?? undefined}>
        {editing && <SocialEditor key={editing.id} item={editing} onDone={() => setEditing(null)} />}
      </Sheet>
      <AddNamedSheet
        open={adding}
        onOpenChange={setAdding}
        title="New experience"
        placeholder="e.g. Bicycles, Umbrellas, Train station"
        onSave={async (name, description) => {
          if (!pet) return "Ralph's profile isn't loaded yet.";
          const res = await insertRow("socialisation_experiences", {
            pet_id: pet.id,
            name,
            description,
            status: "not_introduced",
            sort_order: (items.at(-1)?.sort_order ?? 0) + 10,
            is_default: false,
          });
          return res.ok ? null : res.error;
        }}
      />
    </div>
  );
}

function SocialEditor({ item, onDone }: { item: Socialisation; onDone: () => void }) {
  const [status, setStatus] = useState<SocialStatus>(item.status);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [saving, setSaving] = useState(false);
  return (
    <div>
      <Field label="How is he with it?">
        <ChoiceChips columns={2} size="sm" options={SOCIAL_STATUSES.map((s) => ({ value: s.value, label: s.label }))} value={status} onChange={(v) => v && setStatus(v)} />
      </Field>
      <Field label="Notes">
        <Textarea value={notes} placeholder="How did he react? What helped?" onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {item.last_exposed_on && <p className="mb-5 text-sm text-muted-foreground">Last noted {fmtDate(item.last_exposed_on)}</p>}
      <Button
        size="lg"
        className="w-full"
        loading={saving}
        onClick={async () => {
          setSaving(true);
          const res = await updateRow("socialisation_experiences", item.id, { status, notes: notes.trim() || null });
          setSaving(false);
          if (!res.ok) return toast.error(res.error);
          toast.success(`${item.name}: ${socialStatusMeta(status).label.toLowerCase()}`);
          onDone();
        }}
      >
        Save
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Milestones (memories flagged as milestones)
// ---------------------------------------------------------------------------
function MilestonesTab() {
  const memories = useRows("memories");
  const members = useMembers();
  const { open } = useLogSheet();
  const milestones = memories.filter((m) => m.is_milestone);
  return (
    <div>
      <Button className="mb-5 w-full" variant="secondary" onClick={() => open({ kind: "memory", milestone: true })}>
        <Sparkles /> Add a milestone
      </Button>
      {milestones.length ? (
        <ol className="relative ml-3 border-l-2 border-secondary/60 pl-6">
          {milestones.map((m) => (
            <li key={m.id} className="relative mb-6 last:mb-0">
              <span className="absolute -left-[33px] top-4 grid size-4 place-items-center rounded-full border-2 border-background bg-primary" />
              <button
                type="button"
                onClick={() => open({ kind: "detail", entry: feedFromMemory(m) })}
                className="press w-full overflow-hidden rounded-3xl bg-card text-left shadow-card"
              >
                {m.photo_path && <StorageImage path={m.photo_path} className="aspect-[16/9] w-full" />}
                <div className="p-4">
                  <p className="text-xs font-medium uppercase tracking-[0.1em] text-primary">{fmtDate(m.taken_on)}</p>
                  <p className="mt-1 font-display text-xl font-semibold">{m.milestone_title}</p>
                  {m.caption && <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{m.caption}</p>}
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MemberAvatar members={members} memberId={m.created_by} size="xs" />
                    {members.find((x) => x.id === m.created_by)?.display_name}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState icon={Sparkles} title="His firsts go here">
          First night home, first walk, first full night&apos;s sleep — record them as they happen.
        </EmptyState>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function AddNamedSheet({
  open,
  onOpenChange,
  title,
  placeholder,
  onSave,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  placeholder: string;
  onSave: (name: string, description: string | null) => Promise<string | null>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}>
      <Field label="Name">
        <Input autoFocus value={name} maxLength={60} placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Description (optional)">
        <Input value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <FormError>{error}</FormError>
      <Button
        size="lg"
        className="w-full"
        loading={saving}
        disabled={!name.trim()}
        onClick={async () => {
          setSaving(true);
          const err = await onSave(name.trim(), description.trim() || null);
          setSaving(false);
          if (err) return setError(err);
          toast.success(`${name.trim()} added`);
          setName("");
          setDescription("");
          setError(null);
          onOpenChange(false);
        }}
      >
        Add
      </Button>
    </Sheet>
  );
}

/** "today", "yesterday", or "Sat, 5 Dec". */
function lastNotedDay(day: string): string {
  const rel = relativeDayLabel(day);
  return rel === "Today" || rel === "Yesterday" ? rel.toLowerCase() : rel;
}
