"use client";

import { useEffect, useState } from "react";
import { MEDIA_BUCKET } from "./config";
import { sb } from "./supabase";
import { uuid } from "./utils";

// Photos are resized on the phone before upload (fast on mobile data, light on storage),
// stored privately under `<household_id>/<folder>/`, and shown through short-lived signed URLs.
// Each photo has a small thumbnail sibling: `<name>_t.jpg`.

async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fall back below (e.g. older Safari) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function resizeImage(file: Blob, maxDim: number, quality: number): Promise<Blob> {
  const src = await loadBitmap(file);
  const w = "naturalWidth" in src ? src.naturalWidth : src.width;
  const h = "naturalHeight" in src ? src.naturalHeight : src.height;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const g = canvas.getContext("2d");
  if (!g) throw new Error("Could not prepare the photo");
  g.imageSmoothingQuality = "high";
  g.drawImage(src as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  if ("close" in src) src.close();
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare the photo"))), "image/jpeg", quality),
  );
}

export function thumbPath(path: string) {
  return path.replace(/\.jpg$/, "_t.jpg");
}

/** Resize + upload a photo and its thumbnail. Returns the storage path. */
export async function uploadPhoto(householdId: string, folder: "memories" | "pets", file: File): Promise<string> {
  const [full, thumb] = await Promise.all([resizeImage(file, 1800, 0.84), resizeImage(file, 520, 0.8)]);
  const path = `${householdId}/${folder}/${uuid()}.jpg`;
  const bucket = sb().storage.from(MEDIA_BUCKET);
  const opts = { contentType: "image/jpeg", cacheControl: "31536000", upsert: false };
  const [a, b] = await Promise.all([bucket.upload(path, full, opts), bucket.upload(thumbPath(path), thumb, opts)]);
  if (a.error) throw a.error;
  if (b.error) console.warn("Thumbnail upload failed", b.error);
  return path;
}

export async function deletePhoto(path: string | null | undefined) {
  if (!path) return;
  await sb().storage.from(MEDIA_BUCKET).remove([path, thumbPath(path)]);
}

// ---------------------------------------------------------------------------
// Signed URL cache with request batching
// ---------------------------------------------------------------------------
const TTL_SECONDS = 6 * 60 * 60;
const cache = new Map<string, { url: string; expires: number }>();
const waiting = new Map<string, ((url: string | null) => void)[]>();
let batchTimer: ReturnType<typeof setTimeout> | null = null;

function flushBatch() {
  batchTimer = null;
  const paths = [...waiting.keys()];
  if (!paths.length) return;
  const callbacks = new Map(waiting);
  waiting.clear();
  void sb()
    .storage.from(MEDIA_BUCKET)
    .createSignedUrls(paths, TTL_SECONDS)
    .then(({ data, error }) => {
      const expires = Date.now() + (TTL_SECONDS - 300) * 1000;
      const byPath = new Map<string, string>();
      if (!error && data) {
        for (const item of data) if (item.signedUrl && item.path) byPath.set(item.path, item.signedUrl);
      }
      for (const [p, cbs] of callbacks) {
        const url = byPath.get(p) ?? null;
        if (url) cache.set(p, { url, expires });
        for (const cb of cbs) cb(url);
      }
    });
}

export function signedUrl(path: string): Promise<string | null> {
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.url);
  return new Promise((resolve) => {
    const list = waiting.get(path) ?? [];
    list.push(resolve);
    waiting.set(path, list);
    if (!batchTimer) batchTimer = setTimeout(flushBatch, 16);
  });
}

/** undefined while loading, null if the file can't be signed (e.g. missing). */
export function useSignedUrl(path: string | null | undefined): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(() => {
    if (!path) return null;
    const hit = cache.get(path);
    return hit && hit.expires > Date.now() ? hit.url : undefined;
  });
  useEffect(() => {
    let live = true;
    if (!path) {
      setUrl(null);
      return;
    }
    const hit = cache.get(path);
    setUrl(hit && hit.expires > Date.now() ? hit.url : undefined);
    void signedUrl(path).then((u) => {
      if (live) setUrl(u);
    });
    return () => {
      live = false;
    };
  }, [path]);
  return url;
}
