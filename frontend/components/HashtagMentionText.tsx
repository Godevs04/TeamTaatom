import React, { useState } from 'react';
import { Text, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useRouter } from 'expo-router';
import { searchUsers } from '../services/profile';
import { Linking } from 'react-native';
import { parseChatTextParts, taatomPathFromHref, toChatHref } from '../utils/chatLinks';
import { sanitizeTextContent, sanitizeHashtag, sanitizeMention } from '../utils/sanitize';
import logger from '../utils/logger';

interface HashtagMentionTextProps {
  text: string;
  onHashtagPress?: (hashtag: string) => void;
  onMentionPress?: (username: string) => void;
  style?: any;
  postId?: string; // Optional post ID for context
  /** Override colours (e.g. light tones over dark video overlays). */
  linkColor?: string;
  mentionColor?: string;
  hashtagColor?: string;
}

/**
 * Component that renders text with clickable hashtags and mentions
 * Extracts both hashtags (#tag) and mentions (@username) from text
 */
export const HashtagMentionText: React.FC<HashtagMentionTextProps> = ({
  text,
  onHashtagPress,
  onMentionPress,
  style,
  postId,
  linkColor: linkColorOverride,
  mentionColor: mentionColorOverride,
  hashtagColor: hashtagColorOverride,
}) => {
  const { theme, isDark } = useTheme();
  const router = useRouter();
  const [loadingMention, setLoadingMention] = useState<string | null>(null);

  const handleHashtagPress = (hashtag: string) => {
    // Sanitize hashtag before processing
    const sanitized = sanitizeHashtag(hashtag);
    if (!sanitized || sanitized.length <= 1) {
      logger.warn('Invalid hashtag:', hashtag);
      return;
    }
    
    if (onHashtagPress) {
      onHashtagPress(sanitized);
    } else {
      router.push(`/hashtag/${sanitized.replace(/^#/, '')}`);
    }
  };

  const openUrl = (href: string) => {
    const inAppPath = taatomPathFromHref(href);
    if (inAppPath) {
      router.push(inAppPath as any);
      return;
    }
    Linking.openURL(toChatHref(href)).catch((error) => {
      logger.warn('Failed to open link', error);
    });
  };

  const handleMentionPress = async (username: string) => {
    // Sanitize mention before processing
    const sanitized = sanitizeMention(username);
    if (!sanitized || sanitized.length === 0) {
      logger.warn('Invalid mention:', username);
      return;
    }
    
    if (onMentionPress) {
      onMentionPress(sanitized);
      return;
    }

    try {
      setLoadingMention(sanitized);
      // Resolve the exact @username (not just the first search hit) so the tag
      // always opens the person who was actually mentioned.
      const response = await searchUsers(sanitized, 1, 15);
      const lower = sanitized.toLowerCase();
      const users = response.users || [];
      const exact = users.find((u: any) => String(u?.username || '').toLowerCase() === lower);

      if (exact && exact._id) {
        router.push(`/profile/${exact._id}`);
      } else {
        router.push(`/search?q=${encodeURIComponent(sanitized)}`);
      }
    } catch (error) {
      logger.error('Error searching for user:', error);
      // Fallback to search on error
      router.push(`/search?q=${encodeURIComponent(sanitized)}`);
    } finally {
      setLoadingMention(null);
    }
  };

  // Sanitize text before processing
  const sanitizedText = sanitizeTextContent(text);

  // Split text into parts: URLs first (so "@x.com"/"#a.in" stay mentions/hashtags),
  // then hashtags and @mentions inside the remaining plain runs.
  const parts: Array<{ text: string; type: 'text' | 'hashtag' | 'mention' | 'url'; value?: string }> = [];
  const tokenRegex = /(@[\w.]+|#[\w]+)/gu;

  for (const chunk of parseChatTextParts(sanitizedText)) {
    if (chunk.type === 'url') {
      parts.push({ text: chunk.text, type: 'url', value: chunk.href });
      continue;
    }
    const src = chunk.text;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    const re = new RegExp(tokenRegex.source, tokenRegex.flags);
    while ((match = re.exec(src)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ text: src.substring(lastIndex, match.index), type: 'text' });
      }
      const matchedText = match[0];
      if (matchedText.startsWith('#')) {
        const sanitizedHashtag = sanitizeHashtag(matchedText);
        if (sanitizedHashtag && sanitizedHashtag.length > 1) {
          parts.push({
            text: sanitizedHashtag,
            type: 'hashtag',
            value: sanitizedHashtag.replace(/^#/, ''),
          });
        }
      } else if (matchedText.startsWith('@')) {
        const sanitizedMention = sanitizeMention(matchedText);
        if (sanitizedMention && sanitizedMention.length > 0) {
          parts.push({
            text: `@${sanitizedMention}`,
            type: 'mention',
            value: sanitizedMention,
          });
        }
      }
      lastIndex = match.index + matchedText.length;
    }
    if (lastIndex < src.length) {
      parts.push({ text: src.substring(lastIndex), type: 'text' });
    }
  }

  // If no hashtags, mentions or links found, return plain text
  if (parts.length === 0 || parts.every((p) => p.type === 'text')) {
    return <Text style={[styles.text, { color: theme.colors.text }, style]}>{sanitizedText}</Text>;
  }

  // Three distinct looks so people can tell them apart at a glance (like YouTube comments):
  //   link    -> blue + underline,  @mention -> bold accent blue,  #hashtag -> green
  const linkColor = linkColorOverride || theme.colors.link;
  const mentionColor = mentionColorOverride || theme.colors.link;
  const hashtagColor = hashtagColorOverride || (isDark ? '#4ADE80' : '#0E9F6E');

  return (
    <Text style={[styles.text, { color: theme.colors.text }, style]}>
      {parts.map((part, index) => {
        if (part.type === 'url' && part.value) {
          return (
            <Text
              key={index}
              onPress={() => openUrl(part.value!)}
              style={[styles.url, { color: linkColor }]}
              accessibilityRole="link"
            >
              {part.text}
            </Text>
          );
        }
        if (part.type === 'hashtag' && part.value) {
          return (
            <Text
              key={index}
              onPress={() => handleHashtagPress(part.text)}
              style={[styles.hashtag, { color: hashtagColor }]}
              accessibilityRole="link"
            >
              {part.text}
            </Text>
          );
        }
        if (part.type === 'mention' && part.value) {
          const isLoading = loadingMention === part.value;
          return (
            <Text
              key={index}
              onPress={() => !isLoading && handleMentionPress(part.value!)}
              style={[styles.mention, { color: mentionColor }, isLoading && styles.mentionLoading]}
              accessibilityRole="link"
            >
              {part.text}
            </Text>
          );
        }
        return <Text key={index}>{part.text}</Text>;
      })}
    </Text>
  );
};

const styles = StyleSheet.create({
  text: {
    fontSize: 14,
    lineHeight: 20,
  },
  url: {
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  hashtag: {
    fontWeight: '600',
  },
  mention: {
    fontWeight: '700',
  },
  mentionLoading: {
    opacity: 0.6,
  },
});

export default HashtagMentionText;

