import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import LoadingGlobe from '../../components/LoadingGlobe';
import { useTheme } from '../../context/ThemeContext';
import { resolveShortCode } from '../../services/shortUrl';
import { markShortLinkOpened } from '../../utils/shortLinkIntent';
import { createLogger } from '../../utils/logger';

const logger = createLogger('ShortLink');

/** In-memory resolve cache so repeat taps on the same link open instantly. */
const resolvedPathByCode = new Map<string, string>();

/**
 * Universal Link landing for https://taatom.com/s/:code
 * Resolves the short code via the API and REPLACES itself with the real screen, so the resolver
 * never stays in the back stack: Back from the opened content returns to where the user was,
 * exactly like a YouTube / Instagram link.
 */
export default function ShortLinkResolver() {
  const { code } = useLocalSearchParams<{ code?: string | string[] }>();
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const { theme } = useTheme();
  const [error, setError] = useState<string | null>(null);
  /** This screen instance already handed off to the target — never resolve twice. */
  const handedOffRef = useRef(false);

  const shortCode = Array.isArray(code) ? code[0] : code;

  useEffect(() => {
    let cancelled = false;

    if (!shortCode) {
      setError('Invalid link');
      return undefined;
    }
    if (handedOffRef.current) return undefined;
    markShortLinkOpened(shortCode);

    const go = (path: string) => {
      if (cancelled || handedOffRef.current) return;
      handedOffRef.current = true;
      const normalized = path.startsWith('/') ? path : `/${path}`;
      resolvedPathByCode.set(shortCode, normalized);
      routerRef.current.replace(normalized as any);
    };

    const cached = resolvedPathByCode.get(shortCode);
    if (cached) {
      go(cached);
      return () => {
        cancelled = true;
      };
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      try {
        const resolved = await Promise.race([
          resolveShortCode(shortCode),
          new Promise<never>((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error('This link is taking too long. Try again.')),
              12000
            );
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
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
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
