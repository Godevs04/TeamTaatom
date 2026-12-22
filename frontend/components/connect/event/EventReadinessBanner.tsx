import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { EventReadinessIssue } from '../../../services/community';
import { EVENT_ACCENT } from './eventUi';

type Props = {
  issues: EventReadinessIssue[] | null | undefined;
  isDark: boolean;
  ink: string;
  muted: string;
  busyCode?: string | null;
  onAction: (issue: EventReadinessIssue) => void;
};

const ACTION_LABEL: Record<string, string> = { start_competition: 'Turn scoring on' };

/** Host-only: setup gaps that would leave participants stuck (scoring off, nobody joined). */
export default function EventReadinessBanner({ issues, isDark, ink, muted, busyCode, onAction }: Props) {
  if (!issues?.length) return null;
  return (
    <View style={{ gap: 10, marginBottom: 14 }}>
      {issues.map((issue) => {
        const warn = issue.severity === 'warn';
        const accent = warn ? EVENT_ACCENT.gold : muted;
        const label = issue.action ? ACTION_LABEL[issue.action] : null;
        return (
          <View
            key={issue.code}
            style={[
              styles.card,
              {
                backgroundColor: warn
                  ? isDark
                    ? 'rgba(251,191,36,0.10)'
                    : 'rgba(251,191,36,0.14)'
                  : isDark
                    ? 'rgba(255,255,255,0.04)'
                    : 'rgba(0,0,0,0.03)',
                borderColor: warn ? 'rgba(251,191,36,0.4)' : isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
              },
            ]}
          >
            <View style={styles.row}>
              <Ionicons name={warn ? 'alert-circle-outline' : 'information-circle-outline'} size={20} color={accent} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.title, { color: ink }]}>{issue.title}</Text>
                <Text style={[styles.body, { color: muted }]}>{issue.message}</Text>
              </View>
            </View>
            {label ? (
              <TouchableOpacity
                onPress={() => onAction(issue)}
                disabled={busyCode === issue.code}
                activeOpacity={0.85}
                style={[styles.btn, { backgroundColor: EVENT_ACCENT.green, opacity: busyCode === issue.code ? 0.7 : 1 }]}
                accessibilityRole="button"
              >
                {busyCode === issue.code ? (
                  <ActivityIndicator color="#052E16" />
                ) : (
                  <Text style={styles.btnText}>{label}</Text>
                )}
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, gap: 12 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  title: { fontSize: 15, fontWeight: '800', marginBottom: 3 },
  body: { fontSize: 12.5, lineHeight: 18 },
  btn: { minHeight: 42, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  btnText: { color: '#052E16', fontWeight: '800', fontSize: 14 },
});
