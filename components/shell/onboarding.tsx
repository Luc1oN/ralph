"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Camera, KeyRound, Link2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceChips } from "@/components/ui/chips";
import { Field, FormError, Input } from "@/components/ui/field";
import { Monogram } from "./brand";
import { TAGLINE } from "@/lib/config";
import { formatCode, inviteError, normaliseCode } from "@/lib/invite";
import { uploadPhoto } from "@/lib/media";
import { friendlyAuthError, useSession } from "@/lib/session";
import { sb } from "@/lib/supabase";
import { clampDay, todayKey } from "@/lib/time";
import { cn, deviceLabel } from "@/lib/utils";

function Screen({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
      <div className={cn("w-full max-w-md animate-rise", className)}>{children}</div>
    </div>
  );
}

export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-4">
        <Monogram className="size-16 animate-pulse-soft text-[34px]" />
      </div>
    </div>
  );
}

export function ErrorScreen({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <Screen className="text-center">
      <Monogram className="mx-auto size-14 text-[30px]" />
      <h1 className="mt-6 font-display text-3xl font-semibold">Something&apos;s not right</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{message}</p>
      <Button className="mt-6" onClick={onRetry}>
        Try again
      </Button>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Welcome: set up Ralph's Pack (first time only) or join with a code.
// ---------------------------------------------------------------------------
export function Welcome() {
  const [mode, setMode] = useState<"home" | "setup" | "join">("home");
  const [setupOpen, setSetupOpen] = useState<boolean | null>(null);

  useEffect(() => {
    void sb()
      .rpc("ralph_setup_status")
      .then(({ data }) => setSetupOpen(Boolean((data as { open?: boolean } | null)?.open)));
  }, []);

  if (mode === "setup") return <SetupFlow onBack={() => setMode("home")} />;
  if (mode === "join") return <JoinFlow onBack={() => setMode("home")} />;

  return (
    <Screen>
      <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-b from-secondary-soft to-background px-6 pb-8 pt-12 text-center">
        <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-secondary/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-10 size-56 rounded-full bg-sage/20 blur-3xl" />
        <Monogram className="relative mx-auto size-20 text-[44px]" />
        <h1 className="relative mt-6 font-display text-[40px] font-semibold leading-none tracking-[0.16em]">RALPH</h1>
        <p className="relative mt-3 font-display text-lg italic text-muted-foreground">{TAGLINE}</p>
      </div>
      <p className="mt-8 text-center text-[15px] leading-relaxed text-muted-foreground">
        A private, shared journal of Ralph&apos;s puppyhood — meals, toilet training, sleep, training and the moments
        worth keeping.
      </p>
      <div className="mt-8 space-y-3">
        {setupOpen === null ? (
          <div className="flex justify-center py-3">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : setupOpen ? (
          <Button size="lg" className="w-full" onClick={() => setMode("setup")}>
            Set up Ralph&apos;s Pack <ArrowRight />
          </Button>
        ) : null}
        <Button size="lg" variant={setupOpen ? "outline" : "primary"} className="w-full" onClick={() => setMode("join")}>
          <KeyRound /> I have an invitation code
        </Button>
      </div>
      <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-subtle-foreground">
        <ShieldCheck className="size-3.5" /> Private to your household. No passwords.
      </p>
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// First-time setup
// ---------------------------------------------------------------------------
function SetupFlow({ onBack }: { onBack: () => void }) {
  const { ensureSignedIn, reload } = useSession();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [household, setHousehold] = useState("Ralph's Pack");
  const [petName, setPetName] = useState("Ralph");
  const [breed, setBreed] = useState("Miniature Poodle");
  const [sex, setSex] = useState<"male" | "female" | undefined>("male");
  const [dob, setDob] = useState("");
  const [joined, setJoined] = useState("");
  const [food, setFood] = useState("");
  const [grams, setGrams] = useState("");
  const [meals, setMeals] = useState<number | undefined>(3);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) return setPreview(null);
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  async function finish() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await ensureSignedIn();
      const { data, error: rpcError } = await sb().rpc("ralph_create_household", {
        p_household_name: household.trim() || "Ralph's Pack",
        p_member_name: name.trim(),
        p_pet: {
          name: petName.trim() || "Ralph",
          breed: breed.trim(),
          sex,
          date_of_birth: dob || null,
          date_joined: joined || null,
          food_brand: food.trim() || null,
          food_per_meal_g: grams ? Number(grams) : null,
          meals_per_day: meals ?? 3,
        },
        p_device_label: deviceLabel(),
      });
      if (rpcError) throw new Error(inviteError(rpcError));
      const result = data as { household_id: string; pet_id: string };
      if (photo) {
        try {
          const path = await uploadPhoto(result.household_id, "pets", photo);
          await sb().from("pets").update({ photo_path: path }).eq("id", result.pet_id);
        } catch {
          /* the photo can be added later from Settings */
        }
      }
      await reload();
      router.replace("/");
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    <div key="you">
      <StepHeading eyebrow="Step 1 of 3" title="First, who are you?" />
      <Field label="Your name" hint="This is how your entries will be labelled for everyone in the household.">
        <Input autoFocus value={name} maxLength={40} placeholder="e.g. Shane" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Household name">
        <Input value={household} maxLength={60} onChange={(e) => setHousehold(e.target.value)} />
      </Field>
      <Button size="lg" className="w-full" disabled={!name.trim()} onClick={() => setStep(1)}>
        Continue <ArrowRight />
      </Button>
    </div>,
    <div key="ralph">
      <StepHeading eyebrow="Step 2 of 3" title="Tell us about Ralph" />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name">
          <Input value={petName} maxLength={40} onChange={(e) => setPetName(e.target.value)} />
        </Field>
        <Field label="Breed">
          <Input value={breed} maxLength={60} onChange={(e) => setBreed(e.target.value)} />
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
          value={sex}
          onChange={(v) => setSex(v as "male" | "female" | undefined)}
          allowEmpty
        />
      </Field>
      <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
        <Field label="Date of birth">
          <Input type="date" value={dob} max={todayKey()} onChange={(e) => setDob(clampDay(e.target.value, todayKey()))} />
        </Field>
        <Field label="Came home">
          <Input type="date" value={joined} max={todayKey()} onChange={(e) => setJoined(clampDay(e.target.value, todayKey()))} />
        </Field>
      </div>
      <Field label="Food" hint="Used to pre-fill meal logs. You can change all of this later.">
        <Input value={food} maxLength={80} placeholder="e.g. Royal Canin Mini Puppy" onChange={(e) => setFood(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Grams per meal">
          <Input inputMode="numeric" value={grams} placeholder="e.g. 40" onChange={(e) => setGrams(e.target.value.replace(/[^0-9]/g, ""))} />
        </Field>
        <Field label="Meals a day">
          <ChoiceChips columns={3} size="sm" options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} value={meals} onChange={setMeals} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button size="lg" variant="outline" onClick={() => setStep(0)}>
          <ArrowLeft />
        </Button>
        <Button size="lg" className="flex-1" disabled={!petName.trim()} onClick={() => setStep(2)}>
          Continue <ArrowRight />
        </Button>
      </div>
    </div>,
    <div key="photo">
      <StepHeading eyebrow="Step 3 of 3" title={`A photo of ${petName || "Ralph"}`} />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setPhoto(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="press relative mb-6 block aspect-square w-full overflow-hidden rounded-[32px] border border-dashed border-secondary bg-secondary-soft/60"
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-2 text-primary">
            <Camera className="size-8" strokeWidth={1.5} />
            <span className="text-sm font-medium">Choose a photo</span>
            <span className="text-xs text-muted-foreground">Optional — you can add one later</span>
          </span>
        )}
      </button>
      <FormError>{error}</FormError>
      <div className="flex gap-2">
        <Button size="lg" variant="outline" onClick={() => setStep(1)} disabled={busy}>
          <ArrowLeft />
        </Button>
        <Button size="lg" className="flex-1" loading={busy} onClick={() => void finish()}>
          Create Ralph&apos;s Pack
        </Button>
      </div>
    </div>,
  ];

  return (
    <Screen>
      <button type="button" onClick={step === 0 ? onBack : () => setStep(step - 1)} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> Back
      </button>
      <div className="mb-8 flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-border")} />
        ))}
      </div>
      {steps[step]}
    </Screen>
  );
}

function StepHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="mb-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">{eyebrow}</p>
      <h1 className="mt-2 font-display text-[32px] font-semibold leading-tight">{title}</h1>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Join with an invitation or device-link code
// ---------------------------------------------------------------------------
type Preview =
  | { status: "valid"; kind: "member" | "device"; household_name: string; invited_by: string; display_name: string; expires_at: string }
  | { status: "invalid" | "expired" | "used" | "revoked" };

export function JoinFlow({ initialCode, onBack }: { initialCode?: string | null; onBack?: () => void }) {
  const { ensureSignedIn, reload, ctx } = useSession();
  const router = useRouter();
  const [code, setCode] = useState(initialCode ? formatCode(initialCode) : "");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState("");
  const [checking, setChecking] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const normalised = normaliseCode(code);

  async function check(c = normalised) {
    if (c.length !== 16) return setError("Codes are 16 characters, like ABCD-EFGH-JKMN-PQRS.");
    setChecking(true);
    setError(null);
    const { data, error: rpcError } = await sb().rpc("ralph_preview_invitation", { p_code: c });
    setChecking(false);
    if (rpcError) return setError(friendlyAuthError(rpcError));
    const p = data as Preview;
    setPreview(p);
    if (p.status === "valid") setName(p.display_name ?? "");
    else setError(inviteError(p.status));
  }

  useEffect(() => {
    if (initialCode && normaliseCode(initialCode).length === 16) void check(normaliseCode(initialCode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCode]);

  async function join() {
    if (joining || !preview || preview.status !== "valid") return;
    setJoining(true);
    setError(null);
    try {
      await ensureSignedIn();
      const { error: rpcError } = await sb().rpc("ralph_redeem_invitation", {
        p_code: normalised,
        p_display_name: preview.kind === "member" ? name.trim() : null,
        p_device_label: deviceLabel(),
      });
      if (rpcError) throw new Error(inviteError(rpcError));
      await reload();
      router.replace("/");
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setJoining(false);
    }
  }

  if (ctx) {
    return (
      <Screen className="text-center">
        <Monogram className="mx-auto size-14 text-[30px]" />
        <h1 className="mt-6 font-display text-3xl font-semibold">You&apos;re already in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This device is part of {ctx.household.name} as {ctx.member.display_name}.
        </p>
        <Button className="mt-6" onClick={() => router.replace("/")}>
          Open RALPH
        </Button>
      </Screen>
    );
  }

  const valid = preview?.status === "valid" ? preview : null;

  return (
    <Screen>
      {onBack && (
        <button type="button" onClick={onBack} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft className="size-4" /> Back
        </button>
      )}
      {!valid ? (
        <>
          <StepHeading eyebrow="Join" title="Enter your invitation code" />
          <p className="-mt-3 mb-6 text-sm leading-relaxed text-muted-foreground">
            Ask someone in the household to send you an invitation (Settings → Invite). It looks like{" "}
            <span className="font-mono text-foreground">ABCD-EFGH-JKMN-PQRS</span>.
          </p>
          <Field label="Code">
            <Input
              autoFocus={!initialCode}
              autoCapitalize="characters"
              autoComplete="one-time-code"
              spellCheck={false}
              className="h-14 text-center font-mono text-lg tracking-[0.12em] uppercase"
              value={code}
              maxLength={24}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              onChange={(e) => {
                setCode(e.target.value);
                setPreview(null);
                setError(null);
              }}
            />
          </Field>
          <FormError>{error}</FormError>
          <Button size="lg" className="w-full" loading={checking} disabled={normalised.length !== 16} onClick={() => void check()}>
            Continue <ArrowRight />
          </Button>
        </>
      ) : (
        <>
          <div className="mb-8 rounded-[28px] bg-card p-6 text-center shadow-card">
            <Monogram className="mx-auto size-14 text-[30px]" />
            {valid.kind === "member" ? (
              <>
                <p className="mt-5 text-sm text-muted-foreground">{valid.invited_by} invited you to join</p>
                <h1 className="mt-1 font-display text-3xl font-semibold">{valid.household_name}</h1>
              </>
            ) : (
              <>
                <p className="mt-5 text-sm text-muted-foreground">
                  <Link2 className="mr-1 inline size-4" />
                  Link this device to {valid.household_name}
                </p>
                <h1 className="mt-1 font-display text-3xl font-semibold">as {valid.display_name}</h1>
              </>
            )}
          </div>
          {valid.kind === "member" && (
            <Field label="Your name" hint="Shown on everything you log.">
              <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
          <FormError>{error}</FormError>
          <Button size="lg" className="w-full" loading={joining} disabled={valid.kind === "member" && !name.trim()} onClick={() => void join()}>
            {valid.kind === "member" ? `Join ${valid.household_name}` : "Link this device"}
          </Button>
        </>
      )}
    </Screen>
  );
}
