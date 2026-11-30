"use client";

import { useEffect, useState } from "react";
import { thumbPath, useSignedUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

/** A private photo from Supabase Storage, shown via a signed URL with a soft fade-in. */
export function StorageImage({
  path,
  thumb = false,
  alt = "",
  className,
  imgClassName,
}: {
  path: string | null | undefined;
  thumb?: boolean;
  alt?: string;
  className?: string;
  imgClassName?: string;
}) {
  const [useFull, setUseFull] = useState(false);
  const wanted = path ? (thumb && !useFull ? thumbPath(path) : path) : null;
  const url = useSignedUrl(wanted);
  const [loaded, setLoaded] = useState(false);
  // A thumbnail that can't be found falls back to the full photo.
  useEffect(() => {
    if (thumb && !useFull && url === null && path) setUseFull(true);
  }, [thumb, useFull, url, path]);
  return (
    <span className={cn("relative block overflow-hidden bg-secondary-soft", className)}>
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={(img) => {
            // A cached image can finish loading before React attaches onLoad.
            if (img?.complete && img.naturalWidth > 0 && !loaded) setLoaded(true);
          }}
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => {
            // A missing thumbnail falls back to the full photo.
            if (thumb && !useFull) setUseFull(true);
          }}
          className={cn("size-full object-cover transition-opacity duration-500", loaded ? "opacity-100" : "opacity-0", imgClassName)}
        />
      )}
    </span>
  );
}
