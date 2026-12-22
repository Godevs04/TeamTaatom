export type ChatTextPart =
  | { type: 'text'; text: string }
  | { type: 'url'; text: string; href: string };

const CHAT_URL_RE =
  /(?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|edu|gov|io|app|co|in|me|dev|info|ai|uk|us)(?:\/[^\s<>"']*)?/gi;

const TRAILING_PUNCT_RE = /[),.;:!?]+$/;

export function toChatHref(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function splitTrailingPunctuation(raw: string): { url: string; trailing: string } {
  const match = raw.match(TRAILING_PUNCT_RE);
  if (!match) return { url: raw, trailing: '' };
  return {
    url: raw.slice(0, -match[0].length),
    trailing: match[0],
  };
}

/** Split chat text into plain runs and URL runs. */
export function parseChatTextParts(raw: string): ChatTextPart[] {
  const text = String(raw || '');
  if (!text) return [];

  const parts: ChatTextPart[] = [];
  const re = new RegExp(CHAT_URL_RE.source, CHAT_URL_RE.flags);
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const matched = match[0];
    const start = match.index;
    const prev = start > 0 ? text[start - 1] : '';
    const isBareDomain = !/^(?:https?:\/\/|www\.)/i.test(matched);
    // Keep email addresses intact: "kav@example.com" must not link "example.com".
    if (isBareDomain && /[@#A-Za-z0-9._%+-]/.test(prev)) {
      continue;
    }

    if (start > lastIndex) {
      parts.push({ type: 'text', text: text.slice(lastIndex, start) });
    }

    const { url, trailing } = splitTrailingPunctuation(matched);
    const href = toChatHref(url);
    if (url && href) {
      parts.push({ type: 'url', text: url, href });
    } else {
      parts.push({ type: 'text', text: matched });
    }
    if (trailing) {
      parts.push({ type: 'text', text: trailing });
    }
    lastIndex = start + matched.length;
  }

  if (lastIndex < text.length) {
    parts.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return parts.length > 0 ? parts : [{ type: 'text', text }];
}

export function firstChatUrl(text: string): string | null {
  const match = parseChatTextParts(text).find((part) => part.type === 'url');
  return match && match.type === 'url' ? match.href : null;
}

export function isTaatomHref(href: string): boolean {
  try {
    const parsed = new URL(toChatHref(href));
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    return host === 'taatom.com';
  } catch {
    return false;
  }
}

export function taatomPathFromHref(href: string): string | null {
  try {
    const parsed = new URL(toChatHref(href));
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host !== 'taatom.com') return null;
    const path = `${parsed.pathname || '/'}${parsed.search || ''}`;
    return path && path !== '/' ? path : null;
  } catch {
    return null;
  }
}
