import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Modal,
  Pressable,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

type Mode = 'date' | 'datetime';

type Props = {
  label: string;
  value: Date | null;
  onChange: (next: Date | null) => void;
  mode?: Mode;
  optional?: boolean;
  minimumDate?: Date;
  maximumDate?: Date;
  placeholder?: string;
  disabled?: boolean;
  /** Hex brand color (e.g. emerald for event sheets). Defaults to theme primary. */
  accentColor?: string;
};

function formatDisplay(value: Date | null, mode: Mode): string {
  if (!value || Number.isNaN(value.getTime())) return '';
  if (mode === 'date') {
    return value.toLocaleDateString(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  return value.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function sameInstant(a?: Date | null, b?: Date | null): boolean {
  if (!a || !b) return a === b;
  return a.getTime() === b.getTime();
}

export default function DateTimeField({
  label,
  value,
  onChange,
  mode = 'datetime',
  optional = false,
  minimumDate,
  maximumDate,
  placeholder,
  disabled = false,
  accentColor,
}: Props) {
  const { theme, isDark } = useTheme();
  const ink = theme.colors.text;
  const muted = theme.colors.textSecondary;
  const accent = accentColor || theme.colors.primary;
  const hairline = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  const surface = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)';

  const [iosOpen, setIosOpen] = useState(false);
  const [iosDraft, setIosDraft] = useState<Date>(value || new Date());
  // Freeze bounds while the iOS spinner is open — parent re-renders that pass
  // a fresh `new Date()` for minimumDate otherwise reset the wheels in a loop.
  const frozenMinRef = useRef<Date | undefined>(undefined);
  const frozenMaxRef = useRef<Date | undefined>(undefined);

  const display = useMemo(() => formatDisplay(value, mode), [value, mode]);
  const emptyHint =
    placeholder ||
    (mode === 'date' ? 'Select date' : 'Select date & time') + (optional ? ' (optional)' : '');

  const openAndroid = () => {
    const base = value && !Number.isNaN(value.getTime()) ? value : new Date();
    const min = minimumDate ? new Date(minimumDate.getTime()) : undefined;
    const max = maximumDate ? new Date(maximumDate.getTime()) : undefined;
    DateTimePickerAndroid.open({
      value: base,
      mode: 'date',
      minimumDate: min,
      maximumDate: max,
      onChange: (event: DateTimePickerEvent, selected?: Date) => {
        if (event.type !== 'set' || !selected) return;
        if (mode === 'date') {
          const next = new Date(selected);
          next.setHours(0, 0, 0, 0);
          onChange(next);
          return;
        }
        DateTimePickerAndroid.open({
          value: selected,
          mode: 'time',
          is24Hour: false,
          onChange: (timeEvent: DateTimePickerEvent, timeSelected?: Date) => {
            if (timeEvent.type !== 'set' || !timeSelected) return;
            const merged = new Date(selected);
            merged.setHours(timeSelected.getHours(), timeSelected.getMinutes(), 0, 0);
            onChange(merged);
          },
        });
      },
    });
  };

  const openPicker = () => {
    if (disabled) return;
    if (Platform.OS === 'android') {
      openAndroid();
      return;
    }
    frozenMinRef.current = minimumDate ? new Date(minimumDate.getTime()) : undefined;
    frozenMaxRef.current = maximumDate ? new Date(maximumDate.getTime()) : undefined;
    setIosDraft(value && !Number.isNaN(value.getTime()) ? value : new Date());
    setIosOpen(true);
  };

  const closeIos = () => {
    setIosOpen(false);
    frozenMinRef.current = undefined;
    frozenMaxRef.current = undefined;
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: muted }]}>{label}</Text>
        {optional && value && !disabled ? (
          <TouchableOpacity onPress={() => onChange(null)} hitSlop={8}>
            <Text style={{ color: accent, fontSize: 12, fontWeight: '700' }}>Clear</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <TouchableOpacity
        onPress={openPicker}
        activeOpacity={disabled ? 1 : 0.85}
        disabled={disabled}
        style={[
          styles.field,
          {
            borderColor: hairline,
            backgroundColor: surface,
            opacity: disabled ? 0.65 : 1,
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
          <Ionicons
            name={mode === 'date' ? 'calendar-outline' : 'calendar'}
            size={16}
            color={accent}
          />
        </View>
        <Text
          style={[styles.valueText, { color: display ? ink : muted }]}
          numberOfLines={1}
        >
          {display || emptyHint}
        </Text>
        <Ionicons name="chevron-down" size={16} color={muted} />
      </TouchableOpacity>

      {/* Own Modal so the spinner never sits inside a parent ScrollView (blocks scroll). */}
      {Platform.OS === 'ios' ? (
        <Modal
          visible={iosOpen}
          transparent
          animationType="fade"
          onRequestClose={closeIos}
        >
          <View style={styles.iosModalRoot}>
            <Pressable style={styles.iosBackdrop} onPress={closeIos} />
            <View
              style={[
                styles.iosSheet,
                {
                  borderColor: hairline,
                  backgroundColor: isDark ? '#121820' : '#FFFFFF',
                },
              ]}
            >
              <View style={styles.sheetHeader}>
                <TouchableOpacity onPress={closeIos} hitSlop={8}>
                  <Text style={{ color: muted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <Text style={[styles.sheetTitle, { color: ink }]}>{label}</Text>
                <TouchableOpacity
                  onPress={() => {
                    onChange(iosDraft);
                    closeIos();
                  }}
                  hitSlop={8}
                >
                  <Text style={{ color: accent, fontWeight: '700' }}>Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={iosDraft}
                mode={mode === 'date' ? 'date' : 'datetime'}
                display="spinner"
                locale="en-US"
                themeVariant={isDark ? 'dark' : 'light'}
                minimumDate={frozenMinRef.current}
                maximumDate={frozenMaxRef.current}
                onChange={(_: DateTimePickerEvent, selected?: Date) => {
                  if (!selected) return;
                  // Avoid re-render churn that restarts the spinner animation.
                  setIosDraft((prev) => (sameInstant(prev, selected) ? prev : selected));
                }}
              />
            </View>
          </View>
        </Modal>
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
  label: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  iosModalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  iosBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  iosSheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingBottom: 28,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
});
