"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronRight,
  Copy,
  Download,
  Link2,
  LogOut,
  RefreshCw,
  Scale,
  Share2,
  Smartphone,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { AppearanceSettings } from "@/components/appearance-settings";
import { ExportCard } from "@/components/export-card";
import { PushSettings } from "@/components/push-settings";
import { RoutineCard } from "@/components/routine-settings";
import { Button } from "@/components/ui/button";
import { Card, PageTitle, SectionHeader } from "@/components/ui/card";
import { ChoiceChips } from "@/components/ui/chips";
import { Field, FormError, Input, Textarea } from "@/components/ui/field";
import { MemberAvatar } from "@/components/ui/misc";
import { Sheet } from "@/components/ui/sheet";
import { StorageImage } from "@/components/storage-image";
import { useLogSheet } from "@/components/log/log-sheet";
import { Monogram } from "@/components/shell/brand";
import { TAGLINE } from "@/lib/config";
import { weightLabel } from "@/lib/domain";
import { useMembers, usePet } from "@/lib/hooks";
import { formatCode, inviteError, inviteLink } from "@/lib/invite";
import { deletePhoto, uploadPhoto } from "@/lib/media";
import { useCtx, useSession } from "@/lib/session";
import { discardOutbox, flushOutbox, updateRow, useRows, useStore } from "@/lib/store";
import { sb } from "@/lib/supabase";
import { ageText, ago, clampDay, dayKey, fmtDate, todayKey, until } from "@/lib/time";
import { cn, isIOS, isStandalone } from "@/lib/utils";
import type { Device, Invitation, Member, Pet } from "@/lib/types";

const DEVICE_COLS = "id,household_id,member_id,label,created_at,last_seen_at,revoked_at,revoked_by";
const INVITE_COLS =
  "id,household_id,kind,display_name,member_id,expires_at,created_at,created_by,redeemed_at,redeemed_by_member,revoked_at,revoked_by";

export default function SettingsPage() {
  const ctx = useCtx();
  const pet = usePet();
  const members = useMembers();
  const households = useRows("households");
  const weights = useRows("weight_records");
  const pending = useStore((s) => s.pending);
  const { signOut } = useSession();
  const { open } = useLogSheet();
  const [devices, setDevices] = useState<Device[]>([]);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [sheet, setSheet] = useState<null | "profile" | "invite" | "device" | "name" | "household" | "signout">(null);

  const loadAccess = useCallback(async () => {
    const [d, i] = await Promise.all([
      sb().from("member_devices").select(DEVICE_COLS).is("revoked_at", null).order("created_at"),
      sb().from("invitations").select(INVITE_COLS).order("created_at", { ascending: false }).limit(30),
    ]);
    if (d.data) setDevices(d.data as Device[]);
    if (i.data) setInvites(i.data as Invitation[]);
  }, []);
  useEffect(() => {
    void loadAccess();
  }, [loadAccess]);

  const household = households[0];
  const openInvites = invites.filter((i) => !i.redeemed_at && !i.revoked_at && new Date(i.expires_at) > new Date());
  const latestWeight = weights.at(-1);
  const name = (id: string | null) => members.find((m) => m.id === id)?.display_name ?? "Someone";

  async function revokeInvite(id: string) {
    const { error } = await sb().rpc("ralph_revoke_invitation", { p_invitation_id: id });
    if (error) return toast.error(inviteError(error));
    toast.success("Invitation cancelled");
    void loadAccess();
  }
  async function revokeDevice(d: Device) {
    const { error } = await sb().rpc("ralph_revoke_device", { p_device_id: d.id });
    if (error) return toast.error(inviteError(error));
    toast.success("Device removed");
    void loadAccess();
  }

  return (
    <div className="space-y-7">
      <PageTitle title="Settings" subtitle={household?.name ?? ctx.household.name} />

      {/* Ralph */}
      <section>
        <SectionHeader title={pet?.name ?? "Ralph"} />
        <Card className="overflow-hidden">
          <button type="button" onClick={() => setSheet("profile")} className="press flex w-full items-center gap-4 p-4 text-left">
            {pet?.photo_path ? (
              <StorageImage path={pet.photo_path} thumb className="size-16 rounded-[22px]" />
            ) : (
              <span className="grid size-16 place-items-center rounded-[22px] bg-secondary-soft text-primary">
                <Camera className="size-6" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-display text-2xl font-semibold">{pet?.name}</span>
              <span className="block truncate text-sm text-muted-foreground">
                {[pet?.breed, ageText(pet?.date_of_birth)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <ChevronRight className="size-5 text-muted-foreground" />
          </button>
          <div className="grid grid-cols-3 divide-x divide-border/70 border-t border-border/70 text-center">
            <Stat label="Born" value={pet?.date_of_birth ? fmtDate(pet.date_of_birth) : "–"} />
            <Stat label="Came home" value={pet?.date_joined ? fmtDate(pet.date_joined) : "–"} />
            <button type="button" onClick={() => open({ kind: "weight" })} className="press py-3">
              <p className="text-[15px] font-semibold">{latestWeight ? weightLabel(latestWeight.weight_kg) : "Log"}</p>
              <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Scale className="size-3" /> Weight
              </p>
            </button>
          </div>
        </Card>
      </section>

      {/* Routine: meal times and weigh-in day, with their phone alerts */}
      {pet && (
        <section>
          <SectionHeader title="Routine" />
          <RoutineCard pet={pet} />
        </section>
      )}

      {/* Household */}
      <section>
        <SectionHeader
          title="Household"
          action={
            <button type="button" onClick={() => setSheet("household")} className="text-sm font-medium text-primary">
              Rename
            </button>
          }
        />
        <Card className="p-2">
          {members.map((m) => {
            const count = devices.filter((d) => d.member_id === m.id).length;
            return (
              <div key={m.id} className="flex items-center gap-3 rounded-2xl px-3 py-3">
                <MemberAvatar members={members} memberId={m.id} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold">
                    {m.display_name}
                    {m.id === ctx.member.id && <span className="font-normal text-muted-foreground"> · you</span>}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {count ? `${count} ${count === 1 ? "device" : "devices"}` : "No devices"} · joined {fmtDate(dayKey(m.created_at))}
                  </p>
                </div>
                {m.id === ctx.member.id && (
                  <button type="button" onClick={() => setSheet("name")} className="text-sm font-medium text-primary">
                    Edit
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => setSheet("invite")}
            className="press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-primary hover:bg-muted/60"
          >
            <span className="grid size-9 place-items-center rounded-full bg-primary-soft">
              <UserPlus className="size-[18px]" />
            </span>
            <span className="text-[15px] font-semibold">Invite someone</span>
          </button>
        </Card>
        {openInvites.length > 0 && (
          <Card className="mt-3 p-2">
            {openInvites.map((i) => (
              <div key={i.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
                <span className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground">
                  {i.kind === "member" ? <UserPlus className="size-4" /> : <Link2 className="size-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium">
                    {i.kind === "member" ? `Invitation for ${i.display_name}` : `Device link for ${name(i.member_id)}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    By {name(i.created_by)} · expires {until(i.expires_at)}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void revokeInvite(i.id)}>
                  Cancel
                </Button>
              </div>
            ))}
          </Card>
        )}
      </section>

      {/* Devices */}
      <section>
        <SectionHeader title="Devices" />
        <Card className="p-2">
          {devices.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
              <span className="grid size-9 place-items-center rounded-full bg-muted text-muted-foreground">
                <Smartphone className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium">
                  {name(d.member_id)} · {d.label ?? "Device"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {d.id === ctx.device_id ? "This device" : `Last seen ${ago(d.last_seen_at)}`}
                </p>
              </div>
              {d.id !== ctx.device_id && (
                <Button size="sm" variant="ghost" onClick={() => void revokeDevice(d)}>
                  Remove
                </Button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => setSheet("device")}
            className="press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-primary hover:bg-muted/60"
          >
            <span className="grid size-9 place-items-center rounded-full bg-primary-soft">
              <Link2 className="size-[18px]" />
            </span>
            <span>
              <span className="block text-[15px] font-semibold">Link another device</span>
              <span className="block text-xs text-muted-foreground">The installed app, a new phone, or a laptop</span>
            </span>
          </button>
        </Card>
      </section>

      {/* Reminder notifications */}
      <section>
        <SectionHeader title="Notifications" />
        <PushSettings />
      </section>

      {/* Light / night mode */}
      <section>
        <SectionHeader title="Appearance" />
        <AppearanceSettings />
      </section>

      {/* Export */}
      <section>
        <SectionHeader title="Your data" />
        <ExportCard />
      </section>

      {/* Install + sync */}
      <section>
        <SectionHeader title="App" />
        <Card className="space-y-1 p-2">
          {!isStandalone() && (
            <div className="flex items-start gap-3 rounded-2xl px-3 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                <Download className="size-4" />
              </span>
              <p className="text-[14px] leading-relaxed text-muted-foreground">
                {isIOS()
                  ? "Install: in Safari tap Share → Add to Home Screen. Then use “Link another device” above to sign the installed app in."
                  : "Install: use your browser's Install / Add to Home Screen option."}
              </p>
            </div>
          )}
          <div className="flex items-center gap-3 rounded-2xl px-3 py-3">
            <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", pending ? "bg-clay-soft text-clay" : "bg-sage-soft text-sage")}>
              <RefreshCw className="size-4" />
            </span>
            <p className="flex-1 text-[14px]">{pending ? `${pending} ${pending === 1 ? "entry" : "entries"} waiting to sync` : "Everything is synced"}</p>
            {pending > 0 && (
              <>
                <Button size="sm" variant="secondary" onClick={() => void flushOutbox()}>
                  Retry
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (confirm("Discard the entries that haven't synced? This can't be undone.")) discardOutbox();
                  }}
                >
                  Discard
                </Button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSheet("signout")}
            className="press flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-clay hover:bg-clay-soft/50"
          >
            <span className="grid size-9 place-items-center rounded-full bg-clay-soft">
              <LogOut className="size-4" />
            </span>
            <span className="text-[15px] font-medium">Sign out of this device</span>
          </button>
        </Card>
      </section>

      <footer className="flex flex-col items-center gap-2 pb-4 pt-2 text-center">
        <Monogram className="size-10 text-[22px]" />
        <p className="font-display text-lg font-semibold tracking-[0.16em]">RALPH</p>
        <p className="font-display text-sm italic text-muted-foreground">{TAGLINE}</p>
      </footer>

      <Sheet open={sheet === "profile"} onOpenChange={(o) => !o && setSheet(null)} title={`${pet?.name ?? "Ralph"}'s profile`}>
        {pet && <ProfileForm key={pet.updated_at} pet={pet} onDone={() => setSheet(null)} />}
      </Sheet>
      <Sheet open={sheet === "invite"} onOpenChange={(o) => !o && setSheet(null)} title="Invite someone" description="They'll get their own identity — no passwords.">
        <InviteForm onCreated={() => void loadAccess()} />
      </Sheet>
      <Sheet open={sheet === "device"} onOpenChange={(o) => !o && setSheet(null)} title="Link a device" description="Use a one-time code to sign another device in as the same person.">
        <DeviceLinkForm members={members} me={ctx.member.id} onCreated={() => void loadAccess()} />
      </Sheet>
      <Sheet open={sheet === "name"} onOpenChange={(o) => !o && setSheet(null)} title="Your name">
        <RenameForm
          initial={ctx.member.display_name}
          label="Name"
          onSave={async (v) => {
            const res = await updateRow("household_members", ctx.member.id, { display_name: v } as Partial<Member>);
            return res.ok ? null : res.error;
          }}
          onDone={() => setSheet(null)}
        />
      </Sheet>
      <Sheet open={sheet === "household"} onOpenChange={(o) => !o && setSheet(null)} title="Household name">
        <RenameForm
          initial={household?.name ?? ctx.household.name}
          label="Name"
          onSave={async (v) => {
            const res = await updateRow("households", ctx.household.id, { name: v });
            return res.ok ? null : res.error;
          }}
          onDone={() => setSheet(null)}
        />
      </Sheet>
      <Sheet open={sheet === "signout"} onOpenChange={(o) => !o && setSheet(null)} title="Sign out of this device?">
        <p className="mb-6 text-[15px] leading-relaxed text-muted-foreground">
          RALPH has no passwords, so to get back in on this device you&apos;ll need a device-link code from someone in the
          household (Settings → Link another device). Your data stays safe.
        </p>
        <Button variant="danger" size="lg" className="w-full" onClick={() => void signOut()}>
          <LogOut /> Sign out
        </Button>
      </Sheet>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="py-3">
      <p className="text-[15px] font-semibold">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
function CodeCard({ code, expires, message }: { code: string; expires: string; message: string }) {
  const link = inviteLink(code);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <div className="animate-rise">
      <div className="rounded-3xl bg-card p-5 text-center shadow-card">
        <p className="text-xs text-muted-foreground">One-time code · expires {until(expires)}</p>
        <p className="mt-2 whitespace-nowrap font-mono text-[19px] font-semibold tracking-[0.04em] text-primary-strong sm:text-2xl">{formatCode(code)}</p>
        <p className="mt-3 break-all text-xs text-muted-foreground">{link}</p>
      </div>
      <div className="mt-4 grid gap-2">
        {canShare && (
          <Button size="lg" onClick={() => void navigator.share({ title: "RALPH", text: message, url: link }).catch(() => {})}>
            <Share2 /> Share link
          </Button>
        )}
        <Button
          size="lg"
          variant={canShare ? "outline" : "primary"}
          onClick={() => void navigator.clipboard?.writeText(`${message}\n${link}`).then(() => toast.success("Link copied"))}
        >
          <Copy /> Copy link
        </Button>
      </div>
      <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
        Works once. Anyone with this link can use it, so send it privately. You can cancel it from Settings.
      </p>
    </div>
  );
}

function InviteForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ code: string; expires_at: string } | null>(null);
  if (result)
    return (
      <CodeCard
        code={result.code}
        expires={result.expires_at}
        message={`${name.trim()}, you're invited to Ralph's Pack on RALPH. Open this link on your phone:`}
      />
    );
  return (
    <div>
      <Field label="Their name" hint="Pre-fills their name when they join. They can change it.">
        <Input autoFocus value={name} maxLength={40} placeholder="e.g. Abbie" onChange={(e) => setName(e.target.value)} />
      </Field>
      <FormError>{error}</FormError>
      <Button
        size="lg"
        className="w-full"
        loading={busy}
        disabled={!name.trim()}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const { data, error: rpcError } = await sb().rpc("ralph_create_invitation", { p_kind: "member", p_display_name: name.trim() });
          setBusy(false);
          if (rpcError) return setError(inviteError(rpcError));
          setResult(data as { code: string; expires_at: string });
          onCreated();
        }}
      >
        Create invitation
      </Button>
      <p className="mt-3 text-center text-xs text-muted-foreground">Invitations expire after 3 days and work once.</p>
    </div>
  );
}

function DeviceLinkForm({ members, me, onCreated }: { members: Member[]; me: string; onCreated: () => void }) {
  const [who, setWho] = useState(me);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ code: string; expires_at: string } | null>(null);
  const whoName = members.find((m) => m.id === who)?.display_name ?? "you";
  if (result)
    return (
      <CodeCard
        code={result.code}
        expires={result.expires_at}
        message={`Link a device to RALPH as ${whoName}. Open this link on that device (or enter the code):`}
      />
    );
  return (
    <div>
      {members.length > 1 && (
        <Field label="Sign the device in as">
          <ChoiceChips size="sm" options={members.map((m) => ({ value: m.id, label: m.id === me ? `${m.display_name} (me)` : m.display_name }))} value={who} onChange={(v) => v && setWho(v)} />
        </Field>
      )}
      <ul className="mb-6 space-y-2 text-sm text-muted-foreground">
        <li>• iPhone: after “Add to Home Screen”, open the installed app, tap “I have an invitation code” and enter the code.</li>
        <li>• Lost phone or cleared Safari? Make a link for that person and send it to them.</li>
      </ul>
      <FormError>{error}</FormError>
      <Button
        size="lg"
        className="w-full"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const { data, error: rpcError } = await sb().rpc("ralph_create_invitation", {
            p_kind: "device",
            p_member_id: who,
            p_ttl_minutes: who === me ? 30 : 24 * 60,
          });
          setBusy(false);
          if (rpcError) return setError(inviteError(rpcError));
          setResult(data as { code: string; expires_at: string });
          onCreated();
        }}
      >
        Create device code
      </Button>
    </div>
  );
}

function RenameForm({
  initial,
  label,
  onSave,
  onDone,
}: {
  initial: string;
  label: string;
  onSave: (v: string) => Promise<string | null>;
  onDone: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <Field label={label}>
        <Input autoFocus value={value} maxLength={60} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <FormError>{error}</FormError>
      <Button
        size="lg"
        className="w-full"
        loading={busy}
        disabled={!value.trim()}
        onClick={async () => {
          setBusy(true);
          const err = await onSave(value.trim());
          setBusy(false);
          if (err) return setError(err);
          toast.success("Saved");
          onDone();
        }}
      >
        Save
      </Button>
    </div>
  );
}

function ProfileForm({ pet, onDone }: { pet: Pet; onDone: () => void }) {
  const ctx = useCtx();
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({
    name: pet.name,
    breed: pet.breed ?? "",
    sex: pet.sex ?? undefined,
    date_of_birth: pet.date_of_birth ?? "",
    date_joined: pet.date_joined ?? "",
    food_brand: pet.food_brand ?? "",
    food_per_meal_g: pet.food_per_meal_g ? String(pet.food_per_meal_g) : "",
    training_goal_per_day: pet.training_goal_per_day,
    notes: pet.notes ?? "",
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!photo) return setPreview(null);
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  async function save() {
    setBusy(true);
    setError(null);
    let uploaded: string | null = null;
    try {
      if (photo) uploaded = await uploadPhoto(ctx.household.id, "pets", photo);
      const res = await updateRow("pets", pet.id, {
        name: f.name.trim() || pet.name,
        breed: f.breed.trim() || null,
        sex: f.sex ?? null,
        date_of_birth: f.date_of_birth || null,
        date_joined: f.date_joined || null,
        food_brand: f.food_brand.trim() || null,
        food_per_meal_g: f.food_per_meal_g ? Number(f.food_per_meal_g) : null,
        training_goal_per_day: f.training_goal_per_day,
        notes: f.notes.trim() || null,
        ...(uploaded ? { photo_path: uploaded } : {}),
      });
      if (!res.ok) {
        if (uploaded) void deletePhoto(uploaded);
        return setError(res.error);
      }
      if (uploaded && pet.photo_path) void deletePhoto(pet.photo_path);
      toast.success("Profile saved");
      onDone();
    } catch (e) {
      if (uploaded) void deletePhoto(uploaded);
      setError((e as Error).message || "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) setPhoto(file);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="press relative mx-auto mb-6 block size-32 overflow-hidden rounded-[36px] bg-secondary-soft shadow-card"
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="size-full object-cover" />
        ) : pet.photo_path ? (
          <StorageImage path={pet.photo_path} className="size-full" />
        ) : (
          <span className="grid size-full place-items-center text-primary">
            <Camera className="size-7" />
          </span>
        )}
        <span className="glass absolute inset-x-2 bottom-2 rounded-full py-1 text-[11px] font-semibold">Change photo</span>
      </button>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name">
          <Input value={f.name} maxLength={40} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="Breed">
          <Input value={f.breed} maxLength={60} onChange={(e) => set("breed", e.target.value)} />
        </Field>
      </div>
      <Field label="Boy or girl">
        <ChoiceChips
          columns={2}
          size="sm"
          options={[
            { value: "male", label: "Boy" },
            { value: "female", label: "Girl" },
          ]}
          value={f.sex}
          onChange={(v) => set("sex", v as "male" | "female" | undefined)}
          allowEmpty
        />
      </Field>
      <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
        <Field label="Date of birth">
          <Input type="date" value={f.date_of_birth} max={todayKey()} onChange={(e) => set("date_of_birth", clampDay(e.target.value, todayKey()))} />
        </Field>
        <Field label="Came home">
          <Input type="date" value={f.date_joined} max={todayKey()} onChange={(e) => set("date_joined", clampDay(e.target.value, todayKey()))} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Food">
          <Input value={f.food_brand} maxLength={80} onChange={(e) => set("food_brand", e.target.value)} />
        </Field>
        <Field label="Grams per meal">
          <Input inputMode="numeric" value={f.food_per_meal_g} onChange={(e) => set("food_per_meal_g", e.target.value.replace(/[^0-9]/g, ""))} />
        </Field>
      </div>
      <Field label="Daily training goal" hint="Short sessions a day — used for the ring on Home.">
        <ChoiceChips columns={4} size="sm" options={[2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} value={f.training_goal_per_day} onChange={(v) => v && set("training_goal_per_day", v)} />
      </Field>
      <Field label="Notes">
        <Textarea value={f.notes} placeholder="Vet, microchip, insurance, likes and dislikes…" onChange={(e) => set("notes", e.target.value)} />
      </Field>
      <FormError>{error}</FormError>
      <div className="sticky bottom-0 -mx-5 bg-gradient-to-t from-background via-background to-background/0 px-5 pb-1 pt-4">
        <Button size="lg" className="w-full" loading={busy} onClick={() => void save()}>
          Save profile
        </Button>
      </div>
    </div>
  );
}

