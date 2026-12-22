"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseCaptionParts } from "../lib/caption-parts";
import { searchUsers } from "../lib/api";
import { cn } from "../lib/utils";

type CaptionWithLinksProps = {
  text: string;
  /** Root element for accessibility / SEO */
  as?: "p" | "h1" | "span";
  className?: string;
  /** Extra classes for #hashtag and @mention links */
  linkClassName?: string;
};

export function CaptionWithLinks({ text, as: Tag = "span", className, linkClassName }: CaptionWithLinksProps) {
  const router = useRouter();
  const [loadingMention, setLoadingMention] = React.useState<string | null>(null);

  const parts = React.useMemo(() => parseCaptionParts(text), [text]);

  const onMention = React.useCallback(
    async (username: string) => {
      setLoadingMention(username);
      try {
        const { users } = await searchUsers(username, 15);
        const lower = username.toLowerCase();
        const exact =
          users.find((u) => (u.username || "").toLowerCase() === lower) ?? users[0];
        if (exact?._id) {
          router.push(`/profile/${exact._id}`);
        } else {
          router.push(`/search?q=${encodeURIComponent(username)}`);
        }
      } catch {
        router.push(`/search?q=${encodeURIComponent(username)}`);
      } finally {
        setLoadingMention(null);
      }
    },
    [router]
  );

  if (!parts.length) {
    return <Tag className={cn("whitespace-pre-wrap break-words", className)}>{text}</Tag>;
  }

  // Three distinct looks (like YouTube comments): link = underlined blue,
  // @mention = bold primary, #hashtag = emerald.
  const mentionCn = cn("font-bold text-primary hover:underline", linkClassName);
  const hashtagCn = "font-semibold text-emerald-600 hover:underline dark:text-emerald-400";
  const urlCn = "font-medium text-sky-600 underline underline-offset-2 break-all hover:text-sky-700 dark:text-sky-400";
  const onlyText = parts.every((p) => p.type === "text");

  const inner = onlyText ? (
    <>{parts.map((p, i) => (p.text ? <span key={i}>{p.text}</span> : null))}</>
  ) : (
    <>
      {parts.map((part, index) => {
        if (part.type === "url" && part.value) {
          let internal: string | null = null;
          let isTaatom = false;
          try {
            const u = new URL(part.value);
            if (u.hostname.replace(/^www\./i, "").toLowerCase() === "taatom.com") {
              isTaatom = true;
              internal = `${u.pathname}${u.search}${u.hash}`;
            }
          } catch {
            /* ignore malformed */
          }
          // taatom.com links stay in-app (short links /s/:code are resolved by middleware).
          if (internal && internal !== "/" && !internal.startsWith("/s/")) {
            return (
              <Link
                key={index}
                href={internal}
                className={urlCn}
                prefetch={false}
                onClick={(e) => e.stopPropagation()}
              >
                {part.text}
              </Link>
            );
          }
          return (
            <a
              key={index}
              href={part.value}
              {...(isTaatom
                ? {}
                : { target: "_blank", rel: "noopener noreferrer nofollow ugc" })}
              className={urlCn}
              onClick={(e) => e.stopPropagation()}
            >
              {part.text}
            </a>
          );
        }
        if (part.type === "hashtag" && part.value) {
          return (
            <Link
              key={index}
              href={`/hashtag/${encodeURIComponent(part.value)}`}
              className={hashtagCn}
              prefetch={false}
            >
              {part.text}
            </Link>
          );
        }
        if (part.type === "mention" && part.value) {
          const busy = loadingMention === part.value;
          return (
            <button
              key={index}
              type="button"
              className={cn(mentionCn, "cursor-pointer border-0 bg-transparent p-0", busy && "opacity-60")}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                void onMention(part.value!);
              }}
            >
              {part.text}
            </button>
          );
        }
        return part.text ? <span key={index}>{part.text}</span> : null;
      })}
    </>
  );

  return (
    <Tag className={cn("whitespace-pre-wrap break-words", className)}>
      {inner}
    </Tag>
  );
}
