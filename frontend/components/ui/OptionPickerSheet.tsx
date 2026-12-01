import React from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';

export type OptionPickerItem = {
  value: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  hint?: string;
};

type Props = {
  visible: boolean;
  title: string;
  headerIcon: keyof typeof Ionicons.glyphMap;
  options: OptionPickerItem[];
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
};

/**
 * Bottom sheet single-select list — one grouped list, soft selection, no card stack.
 */
export default function OptionPickerSheet({
  visible,
  title,
  headerIcon,
  options,
  value,
  onChange,
  onClose,
}: Props) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const accent = theme.colors.primary;
  const ink = theme.colors.text;
  const muted = theme.colors.textSecondary;
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const sheetBg = isDark ? theme.colors.surface : '#F7F8FA';
  const listBg = isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Dismiss" />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: sheetBg,
              borderColor: hairline,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)' }]} />

          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View
                style={[
                  styles.headerIconWrap,
                  { backgroundColor: isDark ? `${accent}22` : `${accent}14` },
                ]}
              >
                <Ionicons name={headerIcon} size={16} color={accent} />
              </View>
              <Text style={[styles.title, { color: ink }]} numberOfLines={1}>
                {title}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={[styles.closeBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={16} color={muted} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            bounces={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listPad}
          >
            <View
              style={[
                styles.listGroup,
                {
                  backgroundColor: listBg,
                  borderColor: hairline,
                },
              ]}
            >
              {options.map((item, index) => {
                const selected = value === item.value;
                const isLast = index === options.length - 1;
                return (
                  <Pressable
                    key={item.value || `opt-${item.label}`}
                    onPress={() => {
                      onChange(item.value);
                      onClose();
                    }}
                    style={({ pressed }) => [
                      styles.row,
                      !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
                      selected && {
                        backgroundColor: isDark ? `${accent}18` : `${accent}0F`,
                      },
                      pressed && { opacity: 0.85 },
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <View
                      style={[
                        styles.rowIcon,
                        {
                          backgroundColor: selected
                            ? isDark
                              ? `${accent}28`
                              : `${accent}18`
                            : isDark
                              ? 'rgba(255,255,255,0.06)'
                              : 'rgba(15,23,42,0.04)',
                        },
                      ]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={18}
                        color={selected ? accent : muted}
                      />
                    </View>
                    <View style={styles.rowText}>
                      <Text
                        style={[
                          styles.rowLabel,
                          { color: selected ? accent : ink, fontWeight: selected ? '700' : '500' },
                        ]}
                        numberOfLines={1}
                      >
                        {item.label}
                      </Text>
                      {item.hint ? (
                        <Text style={[styles.rowHint, { color: muted }]} numberOfLines={1}>
                          {item.hint}
                        </Text>
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.check,
                        {
                          borderColor: selected ? accent : hairline,
                          backgroundColor: selected ? accent : 'transparent',
                        },
                      ]}
                    >
                      {selected ? <Ionicons name="checkmark" size={12} color="#fff" /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheet: {
    maxHeight: '72%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOpacity: 0.18,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: -8 },
      },
      android: { elevation: 16 },
    }),
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: 10,
    marginBottom: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    paddingTop: 4,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
    paddingRight: 12,
  },
  headerIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listPad: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  listGroup: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
    gap: 12,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontSize: 15,
    letterSpacing: -0.1,
  },
  rowHint: {
    fontSize: 11,
    marginTop: 2,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
