import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import LoadingGlobe from '../../components/LoadingGlobe';
import { useTheme } from '../../context/ThemeContext';
import { resolveShortCode } from '../../services/shortUrl';
import { consumeShortLinkIntent } from '../../utils/shortLinkIntent';
import { createLogger } from '../../utils/logger';

const logger = createLogger('ShortLink');

/** In-memory resolve cache so a remount / Back onto this screen is instant. */
const resolvedPathByCode = new Map<string, string>();
/** Codes that already navigated away once — a revisit means Back landed here. */
const navigatedAwayCodes = new Set<string>();

/**
 * Universal Link landing for https://taatom.com/s/:code
 * Resolves the short code via API and replaces to the real in-app route.
 * Prevents Expo Router "Unmatched Route" / crash when AASA opens /s/* in-app.
 */
export default function ShortLinkResolver() {
  const { code } = useLocalSearchParams<{ code?: string | string[] }>();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const { theme } = useTheme();
  const [error, setError] = useState<string | null>(null);

  const shortCode = Array.isArray(code) ? code[0] : code;

  useEffect(() => {
    let cancelled = false;

    const go = (path: string) => {
      const normalized = path.startsWith('/') ? path : `/${path}`;
      if (shortCode) {
        resolvedPathByCode.set(shortCode, normalized);
        navigatedAwayCodes.add(shortCode);
      }
      routerRef.current.replace(normalized as any);
    };

    const leaveResolver = () => {
      if (routerRef.current.canGoBack?.()) {
        routerRef.current.back();
        return;
      }
      routerRef.current.replace('/(tabs)/home' as any);
    };

    const run = async () => {
      if (!shortCode) {
        setError('Invalid link');
        return;
      }

      // User pressed Back onto this resolver after we already opened the target.
      // A new WhatsApp/link tap marks intent so we open again; Back has no intent.
      if (navigatedAwayCodes.has(shortCode)) {
        if (!consumeShortLinkIntent(shortCode)) {
          // Linking can arrive a beat after this screen remounts.
          await new Promise((r) => setTimeout(r, 350));
          if (cancelled) return;
          if (!consumeShortLinkIntent(shortCode)) {
            leaveResolver();
            return;
          }
        }
      } else {
        consumeShortLinkIntent(shortCode);
      }

      const cached = resolvedPathByCode.get(shortCode);
      if (cached) {
        go(cached);
        return;
      }

      try {
        const resolved = await Promise.race([
          resolveShortCode(shortCode),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('This link is taking too long. Try again.')), 12000);
          }),
        ]);
        if (cancelled) return;
        const path = resolved.path.startsWith('/') ? resolved.path : `/${resolved.path}`;
        logger.info('Resolved short link', { shortCode, path });
        go(path);
      } catch (e: any) {
        logger.error('Failed to resolve short link', e);
        if (!cancelled) {
          setError(e?.userMessage || e?.message || 'This link is invalid or expired.');
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [shortCode]);

  if (error) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <Text style={[styles.title, { color: theme.colors.text }]}>Link not found</Text>
        <Text style={[styles.body, { color: theme.colors.textSecondary }]}>{error}</Text>
        <TouchableOpacity
          style={[styles.button, { backgroundColor: theme.colors.primary }]}
          onPress={() => router.replace('/(tabs)' as any)}
          activeOpacity={0.8}
        >
          <Text style={styles.buttonText}>Go home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <LoadingGlobe size="large" color={theme.colors.primary} />
      <Text style={[styles.body, { color: theme.colors.textSecondary, marginTop: 16 }]}>
        Opening…
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  body: {
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 20,
  },
  button: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
});
