import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EVENT_ACCENT, formatMoney, ordinal } from './eventUi';

type Props = {
  isDark: boolean;
  ink: string;
  muted: string;
  hairline: string;
  accent: string;
  rulesEnabled: boolean;
  onRulesEnabled: (v: boolean) => void;
  rulesText: string;
  onRulesText: (v: string) => void;
  prizesEnabled: boolean;
  onPrizesEnabled: (v: boolean) => void;
  prizeCurrency: string;
  onPrizeCurrency: (v: string) => void;
  /** One string per place (1st, 2nd, …). */
  prizeAmounts: string[];
  onPrizeAmounts: (v: string[]) => void;
  /** After create: places/amounts may only increase. */
  lockedAmounts?: number[];
  onFocusInput?: () => void;
};

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];
const MAX_PLACES = 20;

export default function PrizeRulesEditor({
  isDark,
  ink,
  muted,
  hairline,
  accent,
  rulesEnabled,
  onRulesEnabled,
  rulesText,
  onRulesText,
  prizesEnabled,
  onPrizesEnabled,
  prizeCurrency,
  onPrizeCurrency,
  prizeAmounts,
  onPrizeAmounts,
  lockedAmounts,
  onFocusInput,
}: Props) {
  const minPlaces = Math.max(1, lockedAmounts?.length || 1);
  const places = Math.max(minPlaces, prizeAmounts.length || 1);
  const amounts = Array.from({ length: places }, (_, i) => prizeAmounts[i] ?? '');
  const inputBg = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)';
  const onTint = 'rgba(80,200,120,0.12)';

  const setPlaces = (n: number) => {
    const next = Math.max(minPlaces, Math.min(MAX_PLACES, n));
    onPrizeAmounts(Array.from({ length: next }, (_, i) => amounts[i] ?? ''));
  };

  const total = amounts.reduce((sum, v) => sum + (Number(v) || 0), 0);

  const medal = (idx: number) =>
    idx === 0 ? EVENT_ACCENT.gold : idx === 1 ? EVENT_ACCENT.silver : idx === 2 ? EVENT_ACCENT.bronze : null;

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.tileRow}>
        <FeatureTile
          icon="book"
          title="Rules"
          sub="Host rules tab"
          on={rulesEnabled}
          onPress={() => onRulesEnabled(!rulesEnabled)}
          accent={accent}
          ink={ink}
          muted={muted}
          hairline={hairline}
          isDark={isDark}
          hint="Show host rules on the event page (Prizes | Rules tab)"
        />
        <FeatureTile
          icon="trophy"
          title="Prizes"
          sub="Display only"
          on={prizesEnabled}
          onPress={() => onPrizesEnabled(!prizesEnabled)}
          accent={accent}
          ink={ink}
          muted={muted}
          hairline={hairline}
          isDark={isDark}
          hint="Display-only prizes per place, no in-app payouts"
        />
      </View>

      {rulesEnabled ? (
        <FadeIn>
          <View style={[styles.block, { borderColor: hairline }]}>
            <View style={styles.blockHead}>
              <Ionicons name="book" size={15} color={accent} />
              <Text style={[styles.blockTitle, { color: ink }]}>Host rules</Text>
            </View>
            <TextInput
              value={rulesText}
              onChangeText={onRulesText}
              onFocus={onFocusInput}
              placeholder="e.g. no AI-generated content, one entry per person…"
              placeholderTextColor={muted}
              multiline
              maxLength={4000}
              style={[styles.textarea, { color: ink, borderColor: hairline, backgroundColor: inputBg }]}
            />
          </View>
        </FadeIn>
      ) : null}

      {prizesEnabled ? (
        <FadeIn>
          <View style={[styles.block, { borderColor: hairline }]}>
            <View style={styles.blockHead}>
              <Ionicons name="trophy" size={15} color={EVENT_ACCENT.gold} />
              <Text style={[styles.blockTitle, { color: ink, flex: 1 }]}>Prize pool</Text>
              <View style={[styles.totalPill, { backgroundColor: onTint, borderColor: hairline }]}>
                <Text style={{ color: accent, fontWeight: '800', fontSize: 12 }}>
                  {formatMoney(total, prizeCurrency)}
                </Text>
              </View>
            </View>
            {lockedAmounts?.length ? (
              <View style={styles.lockRow}>
                <Ionicons name="lock-closed" size={12} color={muted} />
                <Text style={{ color: muted, fontSize: 11 }}>Places and amounts can only go up now</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {CURRENCIES.map((cur) => {
                const on = prizeCurrency === cur;
                return (
                  <TouchableOpacity
                    key={cur}
                    onPress={() => onPrizeCurrency(cur)}
                    style={[
                      styles.chip,
                      { borderColor: on ? accent : hairline, backgroundColor: on ? onTint : 'transparent' },
                    ]}
                  >
                    <Text style={{ color: on ? accent : ink, fontWeight: '700', fontSize: 12 }}>{cur}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.stepperRow}>
              <Ionicons name="podium" size={16} color={muted} />
              <Text style={{ color: ink, fontWeight: '700', fontSize: 13, flex: 1 }}>
                {places} {places === 1 ? 'place' : 'places'}
              </Text>
              <TouchableOpacity
                onPress={() => setPlaces(places - 1)}
                disabled={places <= minPlaces}
                style={[styles.stepBtn, { borderColor: hairline, opacity: places <= minPlaces ? 0.4 : 1 }]}
                accessibilityLabel="Fewer prize places"
              >
                <Ionicons name="remove" size={16} color={ink} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPlaces(places + 1)}
                disabled={places >= MAX_PLACES}
                style={[styles.stepBtn, { borderColor: hairline, opacity: places >= MAX_PLACES ? 0.4 : 1 }]}
                accessibilityLabel="More prize places"
              >
                <Ionicons name="add" size={16} color={ink} />
              </TouchableOpacity>
            </View>
            {amounts.map((val, idx) => {
              const floor = lockedAmounts?.[idx];
              const m = medal(idx);
              return (
                <View key={idx} style={styles.amountRow}>
                  <View
                    style={[
                      styles.placeBadge,
                      m ? { backgroundColor: m } : { backgroundColor: onTint, borderWidth: StyleSheet.hairlineWidth, borderColor: hairline },
                    ]}
                  >
                    <Text style={{ color: m ? '#1F2937' : accent, fontWeight: '900', fontSize: 11 }}>
                      {ordinal(idx + 1)}
                    </Text>
                  </View>
                  <TextInput
                    value={val}
                    onChangeText={(t) => {
                      const cleaned = t.replace(/[^\d.]/g, '').replace(/^(\d*\.?\d*).*$/, '$1').slice(0, 12);
                      onPrizeAmounts(amounts.map((a, i) => (i === idx ? cleaned : a)));
                    }}
                    onFocus={onFocusInput}
                    keyboardType="decimal-pad"
                    placeholder="Amount"
                    placeholderTextColor={muted}
                    style={[styles.amountInput, { color: ink, borderColor: hairline, backgroundColor: inputBg }]}
                  />
                  {floor != null ? <Text style={{ color: muted, fontSize: 10 }}>min {floor}</Text> : null}
                </View>
              );
            })}
          </View>
        </FadeIn>
      ) : null}
    </View>
  );
}

/** Tappable feature card: icon tile, title, one-line sub, animated check badge. */
function FeatureTile({
  icon,
  title,
  sub,
  on,
  onPress,
  accent,
  ink,
  muted,
  hairline,
  isDark,
  hint,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  sub: string;
  on: boolean;
  onPress: () => void;
  accent: string;
  ink: string;
  muted: string;
  hairline: string;
  isDark: boolean;
  hint: string;
}) {
  const check = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(check, { toValue: on ? 1 : 0, friction: 5, tension: 160, useNativeDriver: true }).start();
  }, [on, check]);
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={title}
      accessibilityHint={hint}
      style={[
        styles.tile,
        {
          borderColor: on ? accent : hairline,
          backgroundColor: on ? 'rgba(80,200,120,0.12)' : isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.02)',
        },
      ]}
    >
      <View style={[styles.tileIcon, { backgroundColor: on ? accent : isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}>
        <Ionicons name={icon} size={20} color={on ? '#fff' : muted} />
      </View>
      <Text style={{ color: ink, fontWeight: '800', fontSize: 15, marginTop: 10 }}>{title}</Text>
      <Text style={{ color: muted, fontSize: 11.5, marginTop: 2 }}>{sub}</Text>
      <View style={[styles.tileBadge, { borderColor: on ? accent : hairline, backgroundColor: on ? accent : 'transparent' }]}>
        <Animated.View style={{ transform: [{ scale: check }], opacity: check }}>
          <Ionicons name="checkmark" size={13} color="#fff" />
        </Animated.View>
      </View>
    </TouchableOpacity>
  );
}

/** Soft fade + rise for sections that appear when a tile is switched on. */
function FadeIn({ children }: { children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  return (
    <Animated.View
      style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  block: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 12, gap: 10 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  blockTitle: { fontSize: 14, fontWeight: '800' },
  totalPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tileRow: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, borderWidth: 1.5, borderRadius: 20, padding: 14 },
  tileIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tileBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeBadge: { width: 44, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  textarea: {
    minHeight: 110,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amountInput: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    fontWeight: '600',
  },
});
