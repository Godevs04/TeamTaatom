/** Standalone event entries / ops screen (not nested in the community Events list). */
export function connectEventPath(
  eventId: string | null | undefined,
  opts?: { pageId?: string | null; image?: string | null }
): string {
  if (!eventId) {
    return opts?.pageId ? `/connect/page/${opts.pageId}` : '/connect';
  }
  const params = new URLSearchParams();
  if (opts?.pageId) params.set('pageId', String(opts.pageId));
  // Optional hint so the screen can show profile before/without a full event payload.
  const image = typeof opts?.image === 'string' ? opts.image.trim() : '';
  if (image && /^https?:\/\//i.test(image)) params.set('image', image);
  const qs = params.toString();
  return qs ? `/connect/event/${eventId}?${qs}` : `/connect/event/${eventId}`;
}

/** Deep-link into a community page, optionally opening a specific event or Members. */
export function connectPagePath(
  pageId: string | null | undefined,
  opts?: {
    tab?: 'chats' | 'events' | 'find';
    eventId?: string | null;
    members?: boolean | null;
  }
): string {
  if (!pageId) return '/connect';
  if (opts?.eventId) {
    return connectEventPath(opts.eventId, { pageId });
  }
  const base = `/connect/page/${pageId}`;
  const params = new URLSearchParams();
  if (opts?.tab) {
    params.set('tab', opts.tab);
  }
  if (opts?.members) params.set('members', '1');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/** Quiz-taking screen for a quiz event (participants start/finish within the event window). */
export function connectEventQuizPath(
  eventId: string,
  opts?: { pageId?: string | null }
): string {
  const params = new URLSearchParams();
  if (opts?.pageId) params.set('pageId', String(opts.pageId));
  const qs = params.toString();
  return qs ? `/connect/event/${eventId}/quiz?${qs}` : `/connect/event/${eventId}/quiz`;
}
