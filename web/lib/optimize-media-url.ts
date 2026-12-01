type OptimizeOpts = {
  width?: number;
  height?: number;
  quality?: number;
};

function readEnv(name: string): string {
  try {
    return (typeof process !== 'undefined' && process.env?.[name]) || '';
  } catch {
    return '';
  }
}

/**
 * Image CDN prefix for Sevalla/R2 (Cloudflare Image Resizing or equivalent).
 * Example: https://media.taatom.com/cdn-cgi/image
 *
 * Prefer NEXT_PUBLIC_SEVALLA_IMAGE_CDN. NEXT_PUBLIC_CF_IMAGE_BASE is an alias.
 */
function getSevallaImageCdnBase(): string {
  return (
    readEnv('NEXT_PUBLIC_SEVALLA_IMAGE_CDN') ||
    readEnv('NEXT_PUBLIC_CF_IMAGE_BASE') ||
    ''
  ).replace(/\/+$/, '');
}

/**
 * Width-bounded media URLs for feed/list surfaces on **Sevalla object storage**.
 * No Cloudinary path — production media is Sevalla/R2.
 */
export function optimizeMediaUrl(url: string | null | undefined, opts: OptimizeOpts = {}): string {
  if (!url || typeof url !== 'string') return url || '';
  if (!/^https?:\/\//i.test(url) || url.includes('/cdn-cgi/image/')) return url;

  const cdnBase = getSevallaImageCdnBase();
  if (!cdnBase) return url;

  const width = opts.width ?? 400;
  const quality = opts.quality ?? 75;
  const params = [`width=${width}`, `quality=${quality}`, 'format=auto'];
  if (opts.height) params.push(`height=${opts.height}`, 'fit=scale-down');

  return `${cdnBase}/${params.join(',')}/${url}`;
}
