/**
 * Unified community surface: Events / hub / staff roles apply to both
 * `community` and legacy `connect` categories (app create historically omitted
 * FormData category and stored `connect`).
 */
export function isCommunitySurface(page?: {
  category?: string | null;
  isAdminPage?: boolean | null;
  type?: string | null;
} | null): boolean {
  if (!page) return false;
  if (page.isAdminPage === true) return true;
  return page.category === 'community' || page.category === 'connect';
}
