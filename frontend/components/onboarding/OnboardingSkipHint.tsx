import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

const PROFILE_OPTIONS = [
  { id: 'languages', label: 'Languages' },
  { id: 'nationality', label: 'Nationality' },
  { id: 'location', label: 'Location' },
  { id: 'interests', label: 'Interests' },
] as const;

export type OnboardingProfileOption = (typeof PROFILE_OPTIONS)[number]['id'];

export default function OnboardingSkipHint({
  current,
  note,
}: {
  current?: OnboardingProfileOption;
  note?: string;
}) {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
      ]}
    >
      <Text style={[styles.note, { color: theme.colors.textSecondary }]}>
        {note ||
          'You can skip this for now. Fill it in later from Settings → Personal Details.'}
      </Text>
      {current ? (
        <>
          <Text style={[styles.path, { color: theme.colors.text }]}>
            Settings → Personal Details
          </Text>
          <View style={styles.chips}>
            {PROFILE_OPTIONS.map((option) => {
              const active = option.id === current;
              return (
                <View
                  key={option.id}
                  style={[
                    styles.chip,
                    {
                      borderColor: active ? theme.colors.primary : theme.colors.border,
                      backgroundColor: active ? theme.colors.primary + '18' : 'transparent',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: active ? theme.colors.primary : theme.colors.textSecondary },
                    ]}
                  >
                    {option.label}
                  </Text>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 14,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  note: {
    fontSize: 13,
    lineHeight: 18,
  },
  path: {
    fontSize: 12,
    fontWeight: '700',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
