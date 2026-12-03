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
  const base = `/connect/page/${pageId}`;
  const params = new URLSearchParams();
  if (opts?.eventId) {
    params.set('tab', opts.tab || 'events');
    params.set('eventId', String(opts.eventId));
  } else if (opts?.tab) {
    params.set('tab', opts.tab);
  }
  if (opts?.members) params.set('members', '1');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
