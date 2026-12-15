"use client";

import { useEffect, useState } from "react";
import { Clapperboard, Images } from "lucide-react";
import { cn } from "../../lib/utils";

type PostCoverImageProps = {
  src?: string | null;
  alt?: string;
  variant?: "video" | "photo";
  className?: string;
  imgClassName?: string;
};

/**
 * Renders a post cover/poster. Never shows a broken-image icon — missing or
 * failed loads get a designed placeholder (video film frame / photo icon).
 */
export function PostCoverImage({
  src,
  alt = "",
  variant = "photo",
  className,
  imgClassName,
}: PostCoverImageProps) {
  const [failed, setFailed] = useState(false);
  const trimmed = typeof src === "string" ? src.trim() : "";

  useEffect(() => {
    setFailed(false);
  }, [trimmed]);

  const showImg = Boolean(trimmed) && !failed;

  return (
    <div className={cn("relative h-full w-full overflow-hidden", className)}>
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={trimmed}
          alt={alt}
          loading="lazy"
          onError={() => setFailed(true)}
          className={cn("h-full w-full object-cover", imgClassName)}
        />
      ) : variant === "video" ? (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_28%_18%,rgba(28,115,180,0.4),transparent_55%),linear-gradient(155deg,#0f172a_0%,#1e293b_42%,#0B1F33_100%)]"
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          aria-hidden={alt ? undefined : true}
        >
          <div className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-black/30 sm:w-6" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-black/30 sm:w-6" />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                "repeating-linear-gradient(0deg, transparent, transparent 3px, #fff 3px, #fff 4px)",
            }}
          />
          <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/25 backdrop-blur-[2px] sm:h-16 sm:w-16">
            <Clapperboard className="h-7 w-7 text-white/90 sm:h-8 sm:w-8" strokeWidth={1.5} />
          </div>
          <p className="relative mt-2.5 text-[11px] font-semibold tracking-[0.14em] text-white/65 uppercase">
            Video
          </p>
        </div>
      ) : (
        <div
          className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-slate-200 via-slate-100 to-slate-300 dark:from-zinc-800 dark:via-zinc-800 dark:to-zinc-900"
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          aria-hidden={alt ? undefined : true}
        >
          <Images className="h-10 w-10 text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}
