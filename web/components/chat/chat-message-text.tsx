"use client";

import * as React from "react";
import Link from "next/link";
import { parseChatTextParts, taatomPathFromHref } from "../../lib/chat-links";
import { cn } from "../../lib/utils";

type ChatMessageTextProps = {
  text: string;
  isMe?: boolean;
  className?: string;
};

export function ChatMessageText({ text, isMe = false, className }: ChatMessageTextProps) {
  const parts = React.useMemo(() => parseChatTextParts(text), [text]);
  const linkClass = cn(
    "break-all font-semibold underline underline-offset-2",
    isMe ? "text-white" : "text-primary"
  );

  return (
    <p className={cn("whitespace-pre-wrap break-words", className)}>
      {parts.map((part, index) => {
        if (part.type !== "url") {
          return <span key={index}>{part.text}</span>;
        }
        const inAppPath = taatomPathFromHref(part.href);
        if (inAppPath) {
          return (
            <Link key={index} href={inAppPath} className={linkClass}>
              {part.text}
            </Link>
          );
        }
        return (
          <a
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
          >
            {part.text}
          </a>
        );
      })}
    </p>
  );
}
