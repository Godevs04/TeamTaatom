/**
 * Unified community surface — include legacy `connect` so Events/hub/staff
 * still work for pages created before FormData category was fixed.
 */
export function isCommunitySurface(page?: {
  category?: string | null;
  isAdminPage?: boolean | null;
} | null): boolean {
  if (!page) return false;
  if (page.isAdminPage === true) return true;
  return page.category === "community" || page.category === "connect";
}
