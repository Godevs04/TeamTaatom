import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { formatMoney, ordinal } from './eventUi';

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
  const onTint = isDark ? 'rgba(56,189,248,0.12)' : 'rgba(28,115,180,0.08)';

  const setPlaces = (n: number) => {
    const next = Math.max(minPlaces, Math.min(MAX_PLACES, n));
    onPrizeAmounts(Array.from({ length: next }, (_, i) => amounts[i] ?? ''));
  };

  const total = amounts.reduce((sum, v) => sum + (Number(v) || 0), 0);

  return (
    <View style={{ gap: 12 }}>
      {/* Rules */}
      <View style={[styles.block, { borderColor: hairline }]}>
        <TouchableOpacity
          onPress={() => onRulesEnabled(!rulesEnabled)}
          style={[styles.toggleRow, { backgroundColor: rulesEnabled ? onTint : 'transparent' }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: rulesEnabled }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>Rules</Text>
            <Text style={{ color: muted, fontSize: 11, marginTop: 2 }}>
              Show host rules on the event page (Prizes | Rules tab)
            </Text>
          </View>
          <Ionicons
            name={rulesEnabled ? 'toggle' : 'toggle-outline'}
            size={34}
            color={rulesEnabled ? accent : muted}
          />
        </TouchableOpacity>
        {rulesEnabled ? (
          <TextInput
            value={rulesText}
            onChangeText={onRulesText}
            onFocus={onFocusInput}
            placeholder="Type your rules — e.g. no AI-generated content, one entry per person…"
            placeholderTextColor={muted}
            multiline
            maxLength={4000}
            style={[
              styles.textarea,
              { color: ink, borderColor: hairline, backgroundColor: inputBg },
            ]}
          />
        ) : null}
      </View>

      {/* Prizes */}
      <View style={[styles.block, { borderColor: hairline }]}>
        <TouchableOpacity
          onPress={() => onPrizesEnabled(!prizesEnabled)}
          style={[styles.toggleRow, { backgroundColor: prizesEnabled ? onTint : 'transparent' }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: prizesEnabled }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: ink, fontWeight: '700', fontSize: 13 }}>Prize option</Text>
            <Text style={{ color: muted, fontSize: 11, marginTop: 2 }}>
              Display-only prizes per place — no in-app payouts
            </Text>
          </View>
          <Ionicons
            name={prizesEnabled ? 'toggle' : 'toggle-outline'}
            size={34}
            color={prizesEnabled ? accent : muted}
          />
        </TouchableOpacity>
        {prizesEnabled ? (
          <View style={{ gap: 10, paddingTop: 4 }}>
            {lockedAmounts?.length ? (
              <Text style={{ color: muted, fontSize: 11, lineHeight: 15 }}>
                After the event is created you can only add places or increase amounts — existing
                places and amounts can’t be reduced.
              </Text>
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
                    <Text style={{ color: on ? accent : ink, fontWeight: '700', fontSize: 12 }}>
                      {cur}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.stepperRow}>
              <Text style={{ color: ink, fontWeight: '700', fontSize: 13, flex: 1 }}>
                Prize places ({places})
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
              return (
                <View key={idx} style={styles.amountRow}>
                  <Text style={{ color: ink, fontWeight: '700', width: 44 }}>
                    {ordinal(idx + 1)}
                  </Text>
                  <TextInput
                    value={val}
                    onChangeText={(t) => {
                      const cleaned = t.replace(/[^\d.]/g, '');
                      onPrizeAmounts(amounts.map((a, i) => (i === idx ? cleaned : a)));
                    }}
                    onFocus={onFocusInput}
                    keyboardType="decimal-pad"
                    placeholder="Amount"
                    placeholderTextColor={muted}
                    style={[
                      styles.amountInput,
                      { color: ink, borderColor: hairline, backgroundColor: inputBg },
                    ]}
                  />
                  {floor != null ? (
                    <Text style={{ color: muted, fontSize: 10 }}>min {floor}</Text>
                  ) : null}
                </View>
              );
            })}
            <Text style={{ color: muted, fontSize: 11 }}>
              Total prize pool: {formatMoney(total, prizeCurrency)}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 10, gap: 8 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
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
