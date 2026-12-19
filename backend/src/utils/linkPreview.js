const dns = require('dns').promises;
const net = require('net');
const { URL } = require('url');

const FETCH_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_REDIRECTS = 4;
const CACHE_TTL_MS = 60 * 60 * 1000;
const previewCache = new Map();

const fetch = (...args) =>
  typeof globalThis.fetch === 'function'
    ? globalThis.fetch(...args)
    : import('node-fetch').then((m) => m.default(...args));

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function configuredPreviewHosts() {
  const hosts = new Set(['taatom.com', 'www.taatom.com']);
  const rawValues = [
    process.env.WEB_SHARE_URL,
    process.env.WEB_FRONTEND_URL,
    process.env.FRONTEND_URL,
    process.env.API_BASE_URL,
  ];
  for (const raw of rawValues) {
    if (!raw) continue;
    try {
      const parsed = new URL(String(raw).includes('://') ? String(raw) : `https://${raw}`);
      if (parsed.hostname) hosts.add(parsed.hostname.toLowerCase());
    } catch {
      /* ignore invalid env URLs */
    }
  }
  return hosts;
}

function isConfiguredPreviewHost(hostname) {
  return configuredPreviewHosts().has(String(hostname || '').toLowerCase());
}

function isBlockedHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === 'metadata.google.internal' || host.endsWith('.internal')) return true;
  if (net.isIP(host)) return isBlockedIp(host);
  return false;
}

function isBlockedIp(ip) {
  const value = String(ip || '').toLowerCase();
  if (!value) return true;
  if (value.startsWith('::ffff:')) return isBlockedIp(value.slice(7));
  if (net.isIPv4(value)) {
    const [a, b] = value.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (value === '::1' || value === '::') return true;
  if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')) return true;
  return false;
}

async function assertPublicHttpUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http(s) links can be previewed');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Invalid URL');
  }
  const trustedHost = isConfiguredPreviewHost(parsed.hostname);
  if (!trustedHost && parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Unsupported URL port');
  }
  if (!trustedHost && isBlockedHostname(parsed.hostname)) {
    throw new Error('URL is not allowed');
  }
  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records.length) {
    throw new Error('URL is not allowed');
  }
  if (!trustedHost && records.some((record) => isBlockedIp(record.address))) {
    throw new Error('URL is not allowed');
  }
  return parsed;
}

function youtubeVideoId(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      return parsed.pathname.split('/').filter(Boolean)[0] || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.searchParams.get('v')) return parsed.searchParams.get('v');
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return parts[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}

function readMeta(html, keys) {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i'),
      new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i'),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match?.[1]) return decodeHtml(match[1]);
    }
  }
  return '';
}

function readTitle(html) {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match?.[1] ? decodeHtml(match[1].replace(/\s+/g, ' ')) : '';
}

function absolutizeUrl(maybeUrl, baseUrl) {
  if (!maybeUrl) return '';
  try {
    const resolved = new URL(maybeUrl, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    return resolved.toString();
  } catch {
    return '';
  }
}

async function fetchHtml(startUrl) {
  let current = startUrl;
  for (let i = 0; i <= MAX_REDIRECTS; i += 1) {
    const parsed = await assertPublicHttpUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'TaatomLinkPreview/1.0 (+https://www.taatom.com)',
        },
      });
      const status = response.status;
      if (status >= 300 && status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Invalid redirect');
        current = new URL(location, parsed).toString();
        continue;
      }
      if (!response.ok) throw new Error('Preview fetch failed');
      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        return { finalUrl: parsed.toString(), html: '' };
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const html = buffer.slice(0, MAX_HTML_BYTES).toString('utf8');
      return { finalUrl: parsed.toString(), html };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects');
}

function cacheGet(key) {
  const hit = previewCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    previewCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  previewCache.set(key, { at: Date.now(), value });
  if (previewCache.size > 500) {
    const first = previewCache.keys().next().value;
    previewCache.delete(first);
  }
}

async function resolvePreviewImage(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  try {
    const { generateSignedUrl } = require('../services/mediaService');
    const signed = await generateSignedUrl(value, 'IMAGE');
    if (signed && /^https?:\/\//i.test(signed)) return signed;
  } catch {
    /* fall through */
  }
  return '';
}

function taatomShortCode(parsed) {
  const host = String(parsed.hostname || '').toLowerCase();
  if (!isConfiguredPreviewHost(host) && host !== 'taatom.com' && host !== 'www.taatom.com') {
    return null;
  }
  const match = String(parsed.pathname || '').match(/^\/s\/([^/]+)/);
  return match?.[1] || null;
}

async function previewFromTaatomShortCode(shortCode, originalUrl) {
  try {
    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) return null;
    const ShortUrl = require('../models/ShortUrl');
    const Post = require('../models/Post');
    const Journey = require('../models/Journey');
    const ConnectPage = require('../models/ConnectPage');
    const shortUrl = await ShortUrl.findOne({ shortCode }).lean();
    if (!shortUrl) return null;

    if (shortUrl.connectPageId) {
      const page = await ConnectPage.findById(shortUrl.connectPageId)
        .select('name bio profileImage bannerImage status')
        .lean();
      if (!page || page.status === 'archived') return null;
      return {
        url: originalUrl,
        title: `${page.name || 'Community'} on Taatom`,
        description: (page.bio || `Join ${page.name || 'this community'} on Taatom.`).slice(0, 240),
        image: await resolvePreviewImage(page.bannerImage || page.profileImage || ''),
        siteName: 'Taatom',
      };
    }

    if (shortUrl.journeyId) {
      const journey = await Journey.findById(shortUrl.journeyId)
        .populate('user', 'fullName username')
        .lean();
      if (!journey || journey.isActive === false) return null;
      return {
        url: originalUrl,
        title: `${journey.title || 'Journey'} on Taatom`,
        description: `Check out this journey by ${journey.user?.fullName || 'a traveler'}.`.slice(0, 240),
        image: '',
        siteName: 'Taatom',
      };
    }

    if (shortUrl.postId) {
      const post = await Post.findById(shortUrl.postId).populate('user', 'fullName username').lean();
      if (!post || post.isActive === false) return null;
      const author = post.user?.fullName || post.user?.username || 'a traveler';
      const caption = String(post.caption || post.title || '').trim();
      return {
        url: originalUrl,
        title: caption ? caption.slice(0, 180) : `Post by ${author} on Taatom`,
        description: caption ? `Post by ${author} on Taatom` : `Check out this post by ${author} on Taatom.`,
        image: await resolvePreviewImage(
          post.thumbnailUrl || post.imageUrl || (Array.isArray(post.images) ? post.images[0] : '') || post.thumbnailStorageKey || post.storageKey || ''
        ),
        siteName: 'Taatom',
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function previewFromYoutube(videoId, originalUrl) {
  const fallback = {
    url: originalUrl,
    title: 'YouTube',
    description: '',
    image: `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`,
    siteName: 'YouTube',
  };
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
    await assertPublicHttpUrl(oembedUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(oembedUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'TaatomLinkPreview/1.0 (+https://www.taatom.com)' },
      });
      if (!response.ok) return fallback;
      const data = await response.json();
      return {
        url: originalUrl,
        title: String(data.title || fallback.title).slice(0, 180),
        description: data.author_name ? `YouTube · ${data.author_name}` : 'YouTube',
        image: data.thumbnail_url || fallback.image,
        siteName: 'YouTube',
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return fallback;
  }
}

async function buildLinkPreview(rawUrl) {
  const parsed = await assertPublicHttpUrl(rawUrl);
  const cacheKey = parsed.toString();
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const fallback = {
    url: parsed.toString(),
    title: hostnameOf(parsed.toString()) || parsed.toString(),
    description: '',
    image: '',
    siteName: hostnameOf(parsed.toString()),
  };

  const shortCode = taatomShortCode(parsed);
  if (shortCode) {
    const taatomPreview = await previewFromTaatomShortCode(shortCode, parsed.toString());
    if (taatomPreview) {
      cacheSet(cacheKey, taatomPreview);
      return taatomPreview;
    }
  }

  const videoId = youtubeVideoId(parsed.toString());
  if (videoId) {
    const youtubePreview = await previewFromYoutube(videoId, parsed.toString());
    cacheSet(cacheKey, youtubePreview);
    return youtubePreview;
  }

  try {
    const { finalUrl, html } = await fetchHtml(parsed.toString());
    const title =
      readMeta(html, ['og:title', 'twitter:title']) ||
      readTitle(html) ||
      fallback.title;
    const description = readMeta(html, ['og:description', 'twitter:description', 'description']);
    const image = (await resolvePreviewImage(
      absolutizeUrl(
        readMeta(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']),
        finalUrl
      ) || fallback.image
    )) || fallback.image;
    const siteName = readMeta(html, ['og:site_name']) || hostnameOf(finalUrl) || fallback.siteName;
    const preview = {
      url: parsed.toString(),
      title: title.slice(0, 180),
      description: description.slice(0, 240),
      image,
      siteName: siteName.slice(0, 80),
    };
    cacheSet(cacheKey, preview);
    return preview;
  } catch {
    cacheSet(cacheKey, fallback);
    return fallback;
  }
}

module.exports = {
  buildLinkPreview,
  assertPublicHttpUrl,
};
