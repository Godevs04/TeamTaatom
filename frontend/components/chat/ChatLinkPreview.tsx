import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Linking } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { fetchChatLinkPreview, type ChatLinkPreview as ChatLinkPreviewData } from '../../services/chat';
import { taatomPathFromHref, toChatHref } from '../../utils/chatLinks';
import logger from '../../utils/logger';

type ChatLinkPreviewProps = {
  url: string;
  isOwn?: boolean;
  compact?: boolean;
  onDismiss?: () => void;
};

export default function ChatLinkPreview({
  url,
  isOwn = false,
  compact = false,
  onDismiss,
}: ChatLinkPreviewProps) {
  const router = useRouter();
  const { theme, isDark } = useTheme();
  const [preview, setPreview] = useState<ChatLinkPreviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchChatLinkPreview(url)
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setPreview(data);
          return;
        }
        let host = url;
        try {
          host = new URL(toChatHref(url)).hostname.replace(/^www\./i, '');
        } catch {}
        setPreview({
          url,
          title: host,
          description: '',
          image: '',
          siteName: host,
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const openPreview = () => {
    const href = preview?.url || url;
    const inAppPath = taatomPathFromHref(href);
    if (inAppPath) {
      router.push(inAppPath as any);
      return;
    }
    Linking.openURL(toChatHref(href)).catch((error) => {
      logger.warn('Failed to open chat link preview', error);
    });
  };

  const host = (() => {
    try {
      return new URL(toChatHref(url)).hostname.replace(/^www\./i, '');
    } catch {
      return url;
    }
  })();

  const cardBg = compact
    ? (isDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC')
    : isOwn
      ? 'rgba(255,255,255,0.16)'
      : isDark
        ? 'rgba(255,255,255,0.06)'
        : 'rgba(28, 115, 180, 0.06)';
  const titleColor = compact ? theme.colors.text : isOwn ? '#FFFFFF' : theme.colors.text;
  const metaColor = compact
    ? theme.colors.textSecondary
    : isOwn
      ? 'rgba(255,255,255,0.82)'
      : theme.colors.textSecondary;

  if (!loading && !preview) return null;

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={openPreview}
      style={[
        styles.card,
        compact ? styles.compactCard : styles.bubbleCard,
        { backgroundColor: cardBg, borderColor: compact ? theme.colors.border : 'transparent' },
      ]}
    >
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={isOwn && !compact ? '#FFFFFF' : theme.colors.primary} />
          <Text style={[styles.loadingText, { color: metaColor }]} numberOfLines={1}>
            Loading preview…
          </Text>
        </View>
      ) : (
        <>
          {preview?.image ? (
            <ExpoImage source={{ uri: preview.image }} style={styles.image} contentFit="cover" />
          ) : (
            <View style={[styles.imageFallback, { backgroundColor: isOwn && !compact ? 'rgba(255,255,255,0.12)' : theme.colors.border }]}>
              <Ionicons name="link-outline" size={22} color={titleColor} />
            </View>
          )}
          <View style={styles.body}>
            <Text style={[styles.site, { color: metaColor }]} numberOfLines={1}>
              {preview?.siteName || host}
            </Text>
            <Text style={[styles.title, { color: titleColor }]} numberOfLines={2}>
              {preview?.title || host}
            </Text>
            {preview?.description ? (
              <Text style={[styles.description, { color: metaColor }]} numberOfLines={2}>
                {preview.description}
              </Text>
            ) : null}
          </View>
        </>
      )}
      {onDismiss ? (
        <TouchableOpacity
          onPress={onDismiss}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={styles.dismiss}
          accessibilityLabel="Dismiss link preview"
        >
          <Ionicons name="close" size={16} color={theme.colors.textSecondary} />
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    borderRadius: 12,
  },
  bubbleCard: {
    marginBottom: 8,
  },
  compactCard: {
    borderWidth: 1,
    marginHorizontal: 12,
    marginBottom: 8,
  },
  image: {
    width: '100%',
    height: 132,
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  imageFallback: {
    width: '100%',
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  site: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'lowercase',
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  description: {
    fontSize: 12,
    lineHeight: 16,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  loadingText: {
    fontSize: 13,
    flex: 1,
  },
  dismiss: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
});
