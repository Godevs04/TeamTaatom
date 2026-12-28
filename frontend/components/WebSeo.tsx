import { useEffect } from 'react';
import { Platform } from 'react-native';
import { usePathname } from 'expo-router';

const BASE = 'https://taatom.com';
const DEFAULT_TITLE = 'Taatom — Travel Journal App & Travel Stories';
const DEFAULT_DESCRIPTION =
  'Discover trips, stories, and travelers around the world. Share your journey with photos, location, and music. Join Taatom and bring your travel stories to life.';

const PUBLIC_PAGES: Record<string, { title: string; description: string; canonical: string }> = {
  '/locale': {
    title: 'Travel Destinations and Places to Visit · Taatom',
    description:
      'Discover travel destinations and places to visit on Taatom. Explore historical, cultural, natural, and adventure spots with photos, travel info, and directions.',
    canonical: '/locale',
  },
  '/help': {
    title: 'Travel Journal and Taatom Help Center',
    description:
      'Find answers about sharing trips on Taatom, using Connect and Navigate, adding music to Shorts, managing privacy, and contacting the Taatom support team.',
    canonical: '/help',
  },
  '/privacy': {
    title: 'Privacy Policy · Taatom',
    description:
      'Learn how Taatom collects, uses, and protects personal information, including location data, cookies, analytics, and advertising, and how to manage privacy.',
    canonical: '/privacy',
  },
  '/terms': {
    title: 'Terms of Service · Taatom',
    description:
      'Read the Taatom Terms of Service to understand the rules for creating an account, sharing travel content, using the platform responsibly, and contacting us.',
    canonical: '/terms',
  },
};

function setMeta(attribute: 'name' | 'property', key: string, content: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

/** Metadata for the browser version of the Expo app. Native screens need no document head. */
export default function WebSeo() {
  const pathname = usePathname();

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    const normalized = (pathname || '/').replace(/\/+$/, '').replace(/^\/policies\//, '/');
    const page = PUBLIC_PAGES[normalized];
    const title = page?.title ?? DEFAULT_TITLE;
    const description = page?.description ?? DEFAULT_DESCRIPTION;
    const canonical = `${BASE}${page?.canonical ?? ''}`;

    document.title = title;
    document.documentElement.lang = 'en';
    setMeta('name', 'description', description);
    setMeta('name', 'robots', page ? 'index, follow' : 'noindex, follow');
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:site_name', 'Taatom');
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:url', canonical);
    setMeta('property', 'og:image', `${BASE}/social-preview`);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    setMeta('name', 'twitter:image', `${BASE}/social-preview`);

    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (page) {
      if (!link) {
        link = document.createElement('link');
        link.setAttribute('rel', 'canonical');
        document.head.appendChild(link);
      }
      link.setAttribute('href', canonical);
    } else {
      link?.remove();
    }
  }, [pathname]);

  return null;
}
