import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** Small count bubble pinned to the top-right of an icon; renders nothing at 0. */
export default function UnreadBadge({ count }: { count?: number }) {
  const n = Math.max(0, Number(count) || 0);
  if (!n) return null;
  return (
    <View style={styles.badge} pointerEvents="none" accessibilityElementsHidden>
      <Text style={styles.text}>{n > 9 ? '9+' : String(n)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 20,
    minHeight: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  text: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', lineHeight: 16 },
});
