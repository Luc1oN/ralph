"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ChoiceChips, ToggleRow } from "@/components/ui/chips";
import { Field, Input, Textarea } from "@/components/ui/field";
import { StorageImage } from "@/components/storage-image";
import { FormShell, type FormProps } from "./forms";
import { DateField } from "./when-field";
import { MEMORY_CATEGORIES, MILESTONE_SUGGESTIONS } from "@/lib/domain";
import { usePet } from "@/lib/hooks";
import { deletePhoto, uploadPhoto } from "@/lib/media";
import { useCtx } from "@/lib/session";
import { deleteRow, insertRow, updateRow } from "@/lib/store";
import { isNetworkError } from "@/lib/supabase";
import { todayKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { Memory, MemoryCategory } from "@/lib/types";

export function MemoryForm({
  edit,
  onDone,
  milestone = false,
  milestoneTitle,
}: FormProps<Memory> & { milestone?: boolean; milestoneTitle?: string }) {
  const ctx = useCtx();
  const pet = usePet();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState(edit?.caption ?? "");
  const [day, setDay] = useState(edit?.taken_on ?? todayKey());
  const [category, setCategory] = useState<MemoryCategory>(edit?.category ?? (milestone ? "first" : "everyday"));
  const [isMilestone, setIsMilestone] = useState(edit?.is_milestone ?? milestone);
  const [title, setTitle] = useState(edit?.milestone_title ?? milestoneTitle ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function save() {
    if (saving) return;
    const hasPhoto = Boolean(file || edit?.photo_path);
    if (isMilestone && !title.trim()) return setError("Give the milestone a short title.");
    if (!hasPhoto && !caption.trim() && !title.trim()) return setError("Add a photo or a few words.");
    setSaving(true);
    setError(null);
    let uploaded: string | null = null;
    try {
      if (file) uploaded = await uploadPhoto(ctx.household.id, "memories", file);
      const fields = {
        caption: caption.trim() || null,
        taken_on: day,
        category,
        is_milestone: isMilestone,
        milestone_title: isMilestone ? title.trim() : title.trim() || null,
        ...(uploaded ? { photo_path: uploaded } : {}),
      };
      const res = edit
        ? await updateRow("memories", edit.id, fields)
        : await insertRow("memories", { pet_id: pet!.id, photo_path: uploaded, ...fields });
      if (!res.ok) {
        if (uploaded) void deletePhoto(uploaded);
        setError(res.error);
        return;
      }
      if (edit && uploaded && edit.photo_path) void deletePhoto(edit.photo_path);
      onDone();
      toast.success(edit ? "Memory updated" : isMilestone ? "Milestone saved" : "Memory saved", {
        action: edit ? undefined : { label: "Undo", onClick: () => void deleteRow("memories", res.id).then(() => deletePhoto(uploaded)) },
      });
    } catch (e) {
      if (uploaded) void deletePhoto(uploaded);
      setError(
        isNetworkError(e)
          ? "Couldn't upload — check your connection. Nothing was lost; try again when you have signal."
          : (e as Error).message || "Couldn't save the photo.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormShell saving={saving} error={error} submitLabel={edit ? "Save changes" : isMilestone ? "Save milestone" : "Save memory"} onSubmit={save}>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setFile(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className={cn(
          "press group relative mb-5 block w-full overflow-hidden rounded-3xl border border-dashed border-secondary bg-secondary-soft/60",
          preview || edit?.photo_path ? "aspect-[4/3] border-solid" : "h-40",
        )}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="absolute inset-0 size-full object-cover" />
        ) : edit?.photo_path ? (
          <StorageImage path={edit.photo_path} className="absolute inset-0 size-full" />
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-2 text-primary">
            <ImagePlus className="size-7" strokeWidth={1.6} />
            <span className="text-sm font-medium">{isMilestone ? "Add a photo (optional)" : "Choose a photo"}</span>
          </span>
        )}
        {(preview || edit?.photo_path) && (
          <span className="glass absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium">
            <RefreshCw className="size-3.5" /> Change
          </span>
        )}
      </button>

      <div className="mb-5">
        <ToggleRow
          label="This is a milestone"
          description="Milestones also appear on the Development page."
          checked={isMilestone}
          onChange={setIsMilestone}
        />
      </div>

      {isMilestone && (
        <Field label="Milestone">
          <Input value={title} maxLength={80} placeholder="e.g. First night home" onChange={(e) => setTitle(e.target.value)} />
          <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5">
            {MILESTONE_SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTitle(s)}
                className="press h-8 shrink-0 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground"
              >
                {s}
              </button>
            ))}
          </div>
        </Field>
      )}

      <Field label="Caption">
        <Textarea value={caption} maxLength={1000} placeholder="What was happening?" onChange={(e) => setCaption(e.target.value)} />
      </Field>
      <DateField label="Date" value={day} onChange={setDay} max={todayKey()} />
      <Field label="Category">
        <ChoiceChips size="sm" options={MEMORY_CATEGORIES} value={category} onChange={(v) => v && setCategory(v)} />
      </Field>
    </FormShell>
  );
}
