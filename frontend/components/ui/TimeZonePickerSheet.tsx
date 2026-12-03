import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  TextInput,
  FlatList,
  StyleSheet,
  Platform,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import {
  buildTimeZoneOption,
  getDeviceTimeZone,
  getPopularTimeZones,
  normalizeTimeZone,
  searchTimeZoneOptions,
  type TimeZoneOption,
} from '../../utils/timeZones';

type Props = {
  visible: boolean;
  value?: string | null;
  onChange: (timeZone: string) => void;
  onClose: () => void;
  /**
   * When true, render as an absolute overlay (no second Modal).
   * Required when opened from inside another React Native Modal.
   */
  embedded?: boolean;
};

export default function TimeZonePickerSheet({
  visible,
  value,
  onChange,
  onClose,
  embedded = false,
}: Props) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const accent = theme.colors.primary;
  const ink = theme.colors.text;
  const muted = theme.colors.textSecondary;
  const hairline = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const sheetBg = isDark ? theme.colors.surface : '#FFFFFF';
  const [query, setQuery] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setReady(false);
      return;
    }
    // Defer list work so the sheet paints immediately (avoids "stuck" freeze).
    const t = setTimeout(() => setReady(true), 16);
    return () => clearTimeout(t);
  }, [visible]);

  const selected = normalizeTimeZone(value || getDeviceTimeZone());
  const selectedOption = useMemo(() => buildTimeZoneOption(selected), [selected]);

  const filtered = useMemo(() => {
    if (!ready) return [] as TimeZoneOption[];
    return searchTimeZoneOptions(query, new Date(), 80);
  }, [query, ready]);

  const pick = (tz: string) => {
    onChange(tz);
    setQuery('');
    onClose();
  };

  const renderItem = ({ item }: { item: TimeZoneOption }) => {
    const active = item.id === selected;
    return (
      <TouchableOpacity
        onPress={() => pick(item.id)}
        activeOpacity={0.85}
        style={[
          styles.row,
          {
            borderBottomColor: hairline,
            backgroundColor: active
              ? isDark
                ? `${accent}18`
                : `${accent}0F`
              : 'transparent',
          },
        ]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.city, { color: active ? accent : ink }]} numberOfLines={1}>
            {item.label}
          </Text>
          <Text style={[styles.meta, { color: muted }]} numberOfLines={1}>
            {item.region} · {item.id}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', marginLeft: 10 }}>
          <Text style={[styles.offset, { color: active ? accent : ink }]}>{item.short}</Text>
          <Text style={[styles.meta, { color: muted }]}>{item.offset}</Text>
        </View>
        {active ? (
          <Ionicons name="checkmark-circle" size={18} color={accent} style={{ marginLeft: 8 }} />
        ) : (
          <View style={{ width: 18, marginLeft: 8 }} />
        )}
      </TouchableOpacity>
    );
  };

  if (!visible) return null;

  const body = (
    <View style={styles.root}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Dismiss" />
      <View
        style={[
          styles.sheet,
          {
            backgroundColor: sheetBg,
            borderColor: hairline,
            paddingBottom: Math.max(insets.bottom, 12),
            // Explicit height so FlatList gets a real viewport (maxHeight alone collapses to 0).
            height: embedded ? '78%' : '72%',
          },
        ]}
      >
        <View
          style={[
            styles.handle,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)' },
          ]}
        />
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: ink }]}>Event timezone</Text>
            <Text style={[styles.subtitle, { color: muted }]}>
              Selected: {selectedOption.label} · {selectedOption.short} ({selectedOption.offset})
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={[
              styles.closeBtn,
              { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' },
            ]}
          >
            <Ionicons name="close" size={18} color={ink} />
          </Pressable>
        </View>

        <View
          style={[
            styles.search,
            {
              borderColor: hairline,
              backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F8FAFC',
            },
          ]}
        >
          <Ionicons name="search" size={16} color={muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search city, region, or zone (all IANA)"
            placeholderTextColor={muted}
            style={[styles.searchInput, { color: ink }]}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={16} color={muted} />
            </Pressable>
          ) : null}
        </View>

        <TouchableOpacity
          onPress={() => pick(getDeviceTimeZone())}
          style={[styles.deviceRow, { borderColor: hairline, backgroundColor: isDark ? `${accent}14` : `${accent}0F` }]}
        >
          <Ionicons name="phone-portrait-outline" size={16} color={accent} />
          <Text style={{ color: accent, fontWeight: '700', fontSize: 13, flex: 1 }}>
            Use device timezone ({getDeviceTimeZone()})
          </Text>
        </TouchableOpacity>

        <Text style={[styles.sectionLabel, { color: muted }]}>
          {query.trim()
            ? `Matches · tap to select`
            : `Popular zones · search for any city (${getPopularTimeZones().length}+ shown, all IANA searchable)`}
        </Text>

        {!ready ? (
          <View style={styles.loading}>
            <ActivityIndicator color={accent} />
            <Text style={{ color: muted, marginTop: 8, fontSize: 12 }}>Loading timezones…</Text>
          </View>
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            contentContainerStyle={{ paddingBottom: 8 }}
            initialNumToRender={16}
            maxToRenderPerBatch={16}
            windowSize={5}
            removeClippedSubviews={Platform.OS === 'android'}
            ListEmptyComponent={
              <Text style={{ color: muted, textAlign: 'center', paddingVertical: 24 }}>
                No timezones match “{query.trim()}”
              </Text>
            }
          />
        )}
      </View>
    </View>
  );

  if (embedded) {
    return (
      <View style={styles.embeddedRoot} pointerEvents="auto">
        {body}
      </View>
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      {body}
    </Modal>
  );
}

const styles = StyleSheet.create({
  embeddedRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
  },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'transparent',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexDirection: 'column',
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOpacity: 0.22,
        shadowRadius: 28,
        shadowOffset: { width: 0, height: -10 },
      },
      android: { elevation: 24 },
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
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  title: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  subtitle: { fontSize: 12, marginTop: 3, lineHeight: 16 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 6 },
  deviceRow: {
    marginHorizontal: 16,
    marginBottom: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionLabel: {
    marginHorizontal: 18,
    marginBottom: 4,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  list: {
    flex: 1,
  },
  loading: {
    flex: 1,
    paddingVertical: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  city: { fontSize: 15, fontWeight: '600' },
  meta: { fontSize: 11, marginTop: 2 },
  offset: { fontSize: 13, fontWeight: '700' },
});
