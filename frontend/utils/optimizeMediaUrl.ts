type OptimizeOpts = {
  width?: number;
  height?: number;
  quality?: number;
};

function readEnv(name: string): string {
  try {
    // Expo inlines EXPO_PUBLIC_* at bundle time.
    return (typeof process !== 'undefined' && process.env?.[name]) || '';
  } catch {
    return '';
  }
}

/**
 * Image CDN prefix for Sevalla/R2 objects (Cloudflare Image Resizing or equivalent).
 * Example: https://media.taatom.com/cdn-cgi/image
 *
 * Prefer EXPO_PUBLIC_SEVALLA_IMAGE_CDN. EXPO_PUBLIC_CF_IMAGE_BASE is accepted as an alias.
 */
function getSevallaImageCdnBase(): string {
  return (
    readEnv('EXPO_PUBLIC_SEVALLA_IMAGE_CDN') ||
    readEnv('EXPO_PUBLIC_CF_IMAGE_BASE') ||
    ''
  ).replace(/\/+$/, '');
}

function isAlreadyResized(url: string): boolean {
  return url.includes('/cdn-cgi/image/');
}

/**
 * Width-bounded URLs for list/thumb surfaces on **Sevalla object storage**.
 *
 * Sevalla/R2 does not transform images by itself. When
 * `EXPO_PUBLIC_SEVALLA_IMAGE_CDN` is set (e.g. Cloudflare Image Resizing in
 * front of the bucket/public URL), list UIs request a resized derivative.
 * Signed / opaque URLs without a CDN base are returned unchanged.
 */
export function optimizeMediaUrl(url: string | null | undefined, opts: OptimizeOpts = {}): string {
  if (!url || typeof url !== 'string') return url || '';
  if (!/^https?:\/\//i.test(url) || isAlreadyResized(url)) return url;

  const cdnBase = getSevallaImageCdnBase();
  if (!cdnBase) return url;

  const width = opts.width ?? 400;
  const quality = opts.quality ?? 75;
  const params = [`width=${width}`, `quality=${quality}`, 'format=auto'];
  if (opts.height) params.push(`height=${opts.height}`, 'fit=scale-down');

  return `${cdnBase}/${params.join(',')}/${url}`;
}
