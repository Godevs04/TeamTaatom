import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import {
  getDeviceTimeZone,
  getTimeZoneOffsetLabel,
  getTimeZoneShortName,
  normalizeTimeZone,
  searchTimeZoneOptions,
  timeZoneCityLabel,
  type TimeZoneOption,
} from '../../utils/timeZones';

type Props = {
  value: string;
  onChange: (timeZone: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Hex brand color (e.g. emerald for event sheets). Defaults to theme primary. */
  accentColor?: string;
};

type ResultsProps = {
  query: string;
  selected: string;
  accent: string;
  ink: string;
  muted: string;
  isDark: boolean;
  onPick: (tz: string) => void;
};

/** Isolated so typing in the search field doesn't remount/focus-fight the list work. */
const TimeZoneResults = memo(function TimeZoneResults({
  query,
  selected,
  accent,
  ink,
  muted,
  isDark,
  onPick,
}: ResultsProps) {
  const options = useMemo(() => searchTimeZoneOptions(query, new Date(), 50), [query]);
  const grouped = useMemo(() => {
    const map = new Map<string, TimeZoneOption[]>();
    for (const opt of options) {
      const list = map.get(opt.region) || [];
      list.push(opt);
      map.set(opt.region, list);
    }
    return Array.from(map.entries());
  }, [options]);

  return (
    <ScrollView
      style={{ maxHeight: 280 }}
      nestedScrollEnabled
      keyboardShouldPersistTaps="always"
      keyboardDismissMode="none"
      showsVerticalScrollIndicator={false}
    >
      {grouped.map(([region, items]) => (
        <View key={region}>
          <Text style={[styles.regionLabel, { color: muted }]}>{region}</Text>
          {items.map((item) => {
            const active = item.id === selected;
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => onPick(item.id)}
                activeOpacity={0.85}
                style={[
                  styles.row,
                  active
                    ? { backgroundColor: isDark ? `${accent}14` : `${accent}0A` }
                    : null,
                ]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={{
                      color: active ? accent : ink,
                      fontSize: 14,
                      fontWeight: active ? '700' : '600',
                    }}
                    numberOfLines={1}
                  >
                    {item.label}
                  </Text>
                  <Text style={{ color: muted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                    {item.short} · {item.offset}
                  </Text>
                </View>
                {active ? (
                  <Ionicons name="checkmark" size={18} color={accent} />
                ) : (
                  <Text style={{ color: muted, fontSize: 11, fontWeight: '500' }}>
                    {item.offset.replace('UTC', '')}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
      {options.length === 0 ? (
        <Text style={{ color: muted, textAlign: 'center', paddingVertical: 24, fontSize: 13 }}>
          No matches for “{query.trim()}”
        </Text>
      ) : null}
    </ScrollView>
  );
});

/**
 * Elegant inline timezone field — matches DateTimeField visual language.
 */
export default function TimeZoneInlinePicker({
  value,
  onChange,
  open: openProp,
  onOpenChange,
  accentColor,
}: Props) {
  const { theme, isDark } = useTheme();
  const accent = accentColor || theme.colors.primary;
  const ink = theme.colors.text;
  const muted = theme.colors.textSecondary;
  const hairline = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const surface = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)';
  const panelBg = isDark ? theme.colors.surface : '#FFFFFF';
  const [internalOpen, setInternalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const inputRef = useRef<React.ElementRef<typeof TextInput>>(null);

  const open = openProp ?? internalOpen;
  const setOpen = (next: boolean) => {
    onOpenChange?.(next);
    if (openProp === undefined) setInternalOpen(next);
    if (!next) {
      setQuery('');
      setDebouncedQuery('');
    }
  };

  // Keep TextInput responsive; only filter the list after a short pause.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 120);
    return () => clearTimeout(t);
  }, [query]);

  const selected = normalizeTimeZone(value || getDeviceTimeZone());
  const selectedShort = getTimeZoneShortName(selected);
  const selectedOffset = getTimeZoneOffsetLabel(selected);
  const summary = `${timeZoneCityLabel(selected)} · ${selectedShort} · ${selectedOffset}`;
  const deviceTz = useMemo(() => getDeviceTimeZone(), []);

  const pick = (tz: string) => {
    onChange(tz);
    setOpen(false);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: muted }]}>Timezone</Text>
        {open ? (
          <TouchableOpacity onPress={() => setOpen(false)} hitSlop={8}>
            <Text style={{ color: accent, fontSize: 12, fontWeight: '700' }}>Done</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <TouchableOpacity
        onPress={() => setOpen(!open)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Change event timezone"
        style={[
          styles.field,
          {
            borderColor: open ? accent : hairline,
            backgroundColor: surface,
          },
        ]}
      >
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: accentColor
                ? `${accentColor}1F`
                : isDark
                  ? 'rgba(56,189,248,0.14)'
                  : 'rgba(28,115,180,0.1)',
            },
          ]}
        >
          <Ionicons name="globe-outline" size={16} color={accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.valueText, { color: ink }]} numberOfLines={1}>
            {summary}
          </Text>
          <Text style={[styles.metaText, { color: muted }]} numberOfLines={1}>
            {selected}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={muted} />
      </TouchableOpacity>

      {open ? (
        <View style={[styles.panel, { borderColor: hairline, backgroundColor: panelBg }]}>
          <View
            style={[
              styles.search,
              {
                borderColor: hairline,
                backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)',
              },
            ]}
          >
            <Ionicons name="search" size={15} color={muted} />
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={setQuery}
              placeholder="Search city or country"
              placeholderTextColor={muted}
              style={[styles.searchInput, { color: ink }]}
              autoCorrect={false}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              blurOnSubmit={false}
              returnKeyType="search"
              // Avoid iOS clear-button focus glitches while typing.
              clearButtonMode="never"
            />
            {query.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setQuery('');
                  setDebouncedQuery('');
                  inputRef.current?.focus();
                }}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={16} color={muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            onPress={() => pick(deviceTz)}
            activeOpacity={0.85}
            style={styles.deviceRow}
          >
            <Ionicons name="locate-outline" size={15} color={accent} />
            <Text style={{ color: accent, fontWeight: '600', fontSize: 13, flex: 1 }}>
              Current device · {timeZoneCityLabel(deviceTz)}
            </Text>
            <Text style={{ color: muted, fontSize: 11 }}>{getTimeZoneOffsetLabel(deviceTz)}</Text>
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: hairline }]} />

          <TimeZoneResults
            query={debouncedQuery}
            selected={selected}
            accent={accent}
            ink={ink}
            muted={muted}
            isDark={isDark}
            onPick={pick}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  label: { fontSize: 12, fontWeight: '700' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueText: { fontSize: 14, fontWeight: '600' },
  metaText: { fontSize: 11, marginTop: 2 },
  panel: {
    marginTop: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0f172a',
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { height: 4, width: 0 },
      },
      android: { elevation: 2 },
    }),
  },
  search: {
    marginHorizontal: 10,
    marginTop: 10,
    marginBottom: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: Platform.OS === 'ios' ? 9 : 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 6 },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 12 },
  regionLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.3,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
});
