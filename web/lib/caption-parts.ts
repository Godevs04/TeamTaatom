import { sanitizeHashtag, sanitizeMention, sanitizeTextContent } from "./caption-sanitize";

export type CaptionPart = {
  text: string;
  type: "text" | "hashtag" | "mention" | "url";
  value?: string;
};

const TOKEN_RE = /(@[\w.]+|#[\w]+)/gu;

const URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|edu|gov|io|app|co|in|me|dev|info|ai|uk|us)(?:\/[^\s<>"']*)?/gi;
const TRAILING_PUNCT_RE = /[),.;:!?]+$/;

export function toHref(raw: string): string {
  const t = String(raw || "").trim();
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

/** Split into plain runs and URL runs (same rules as the mobile app / chat). */
function splitUrls(text: string): Array<{ type: "text" | "url"; text: string; href?: string }> {
  const out: Array<{ type: "text" | "url"; text: string; href?: string }> = [];
  const re = new RegExp(URL_RE.source, URL_RE.flags);
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const matched = m[0];
    const start = m.index;
    const prev = start > 0 ? text[start - 1] : "";
    const bare = !/^(?:https?:\/\/|www\.)/i.test(matched);
    // Keep emails, @user.com mentions and #tag.in hashtags intact.
    if (bare && /[@#A-Za-z0-9._%+-]/.test(prev)) continue;
    if (start > last) out.push({ type: "text", text: text.slice(last, start) });
    const tr = matched.match(TRAILING_PUNCT_RE);
    const url = tr ? matched.slice(0, -tr[0].length) : matched;
    if (url) out.push({ type: "url", text: url, href: toHref(url) });
    if (tr) out.push({ type: "text", text: tr[0] });
    last = start + matched.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

/**
 * Split caption into plain text, hashtags, and @mentions (same rules as mobile HashtagMentionText).
 */
export function parseCaptionParts(raw: string): CaptionPart[] {
  const sanitizedText = sanitizeTextContent(raw);
  if (!sanitizedText) return [];

  const parts: CaptionPart[] = [];

  for (const chunk of splitUrls(sanitizedText)) {
    if (chunk.type === "url") {
      parts.push({ text: chunk.text, type: "url", value: chunk.href });
      continue;
    }
    const src = chunk.text;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    const re = new RegExp(TOKEN_RE.source, TOKEN_RE.flags);
    while ((match = re.exec(src)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ text: src.slice(lastIndex, match.index), type: "text" });
      }
      const matchedText = match[0];
      if (matchedText.startsWith("#")) {
        const tag = sanitizeHashtag(matchedText);
        if (tag.length > 1) {
          parts.push({ text: tag, type: "hashtag", value: tag.replace(/^#/, "") });
        }
      } else if (matchedText.startsWith("@")) {
        const user = sanitizeMention(matchedText);
        if (user) {
          parts.push({ text: `@${user}`, type: "mention", value: user });
        }
      }
      lastIndex = match.index + matchedText.length;
    }
    if (lastIndex < src.length) {
      parts.push({ text: src.slice(lastIndex), type: "text" });
    }
  }

  return parts;
}
