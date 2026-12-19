"use client";

import * as React from "react";
import Link from "next/link";
import { Link2, X } from "lucide-react";
import { getChatLinkPreview, type ChatLinkPreview } from "../../lib/api";
import { taatomPathFromHref, toChatHref } from "../../lib/chat-links";
import { cn } from "../../lib/utils";

type ChatLinkPreviewCardProps = {
  url: string;
  isMe?: boolean;
  compact?: boolean;
  onDismiss?: () => void;
};

export function ChatLinkPreviewCard({
  url,
  isMe = false,
  compact = false,
  onDismiss,
}: ChatLinkPreviewCardProps) {
  const [preview, setPreview] = React.useState<ChatLinkPreview | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getChatLinkPreview(url)
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setPreview(data);
          return;
        }
        let host = url;
        try {
          host = new URL(toChatHref(url)).hostname.replace(/^www\./i, "");
        } catch {}
        setPreview({
          url,
          title: host,
          description: "",
          image: "",
          siteName: host,
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const href = preview?.url || url;
  const inAppPath = taatomPathFromHref(href);
  const host = (() => {
    try {
      return new URL(toChatHref(url)).hostname.replace(/^www\./i, "");
    } catch {
      return url;
    }
  })();

  if (!loading && !preview) return null;

  const cardClass = cn(
    "relative overflow-hidden rounded-xl text-left",
    compact
      ? "mb-2 border border-slate-200 bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900"
      : isMe
        ? "mb-2 bg-white/15"
        : "mb-2 bg-black/5 dark:bg-white/5"
  );

  const body = (
    <>
      {loading ? (
        <div className={cn("px-3 py-3 text-xs", isMe && !compact ? "text-white/80" : "text-slate-500 dark:text-zinc-400")}>
          Loading preview…
        </div>
      ) : (
        <>
          {preview?.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.image} alt="" className="h-32 w-full object-cover" />
          ) : (
            <div className={cn("flex h-16 items-center justify-center", isMe && !compact ? "bg-white/10" : "bg-slate-200/70 dark:bg-zinc-800")}>
              <Link2 className="h-5 w-5 opacity-70" />
            </div>
          )}
          <div className="space-y-0.5 px-3 py-2">
            <p className={cn("truncate text-[11px] font-semibold lowercase", isMe && !compact ? "text-white/80" : "text-slate-500 dark:text-zinc-400")}>
              {preview?.siteName || host}
            </p>
            <p className={cn("line-clamp-2 text-sm font-bold leading-snug", isMe && !compact ? "text-white" : "text-slate-900 dark:text-zinc-100")}>
              {preview?.title || host}
            </p>
            {preview?.description ? (
              <p className={cn("line-clamp-2 text-xs leading-snug", isMe && !compact ? "text-white/80" : "text-slate-500 dark:text-zinc-400")}>
                {preview.description}
              </p>
            ) : null}
          </div>
        </>
      )}
      {onDismiss ? (
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onDismiss();
          }}
          className="absolute right-2 top-2 rounded-full bg-white/95 p-1 text-slate-600 shadow-sm"
          aria-label="Dismiss link preview"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </>
  );

  if (inAppPath) {
    return (
      <Link href={inAppPath} className={cardClass}>
        {body}
      </Link>
    );
  }

  return (
    <a href={toChatHref(href)} target="_blank" rel="noopener noreferrer" className={cardClass}>
      {body}
    </a>
  );
}
