import React, { useMemo } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { Linking } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { parseChatTextParts, taatomPathFromHref, toChatHref } from '../../utils/chatLinks';
import logger from '../../utils/logger';

type ChatMessageTextProps = {
  text: string;
  isOwn?: boolean;
  style?: StyleProp<TextStyle>;
};

export default function ChatMessageText({ text, isOwn = false, style }: ChatMessageTextProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const parts = useMemo(() => parseChatTextParts(text), [text]);
  const linkColor = isOwn ? '#FFFFFF' : theme.colors.link;

  const openHref = (href: string) => {
    const inAppPath = taatomPathFromHref(href);
    if (inAppPath) {
      router.push(inAppPath as any);
      return;
    }
    Linking.openURL(toChatHref(href)).catch((error) => {
      logger.warn('Failed to open chat link', error);
    });
  };

  if (parts.length === 0) {
    return <Text style={style}>{text}</Text>;
  }

  return (
    <Text style={style}>
      {parts.map((part, index) => {
        if (part.type !== 'url') {
          return <Text key={index}>{part.text}</Text>;
        }
        return (
          <Text
            key={index}
            onPress={() => openHref(part.href)}
            style={{
              color: linkColor,
              textDecorationLine: 'underline',
              fontWeight: '600',
            }}
            accessibilityRole="link"
          >
            {part.text}
          </Text>
        );
      })}
    </Text>
  );
}
