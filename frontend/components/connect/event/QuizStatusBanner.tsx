import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { QuizAvailability, QuizHostAction } from '../../../services/community';
import { EVENT_ACCENT } from './eventUi';

export type QuizStatusInfo = {
  availability: QuizAvailability;
  isHost: boolean;
  hostAction: QuizHostAction;
};

type Props = {
  status: QuizStatusInfo | null | undefined;
  isDark: boolean;
  ink: string;
  muted: string;
  onAddQuestions: () => void;
  onRelease: () => void;
  releasing?: boolean;
};

type Copy = {
  icon: keyof typeof Ionicons.glyphMap;
  tone: 'warn' | 'ready' | 'info';
  title: string;
  body: string;
  primary?: { label: string; action: 'add' | 'release' };
  secondary?: { label: string; action: 'add' };
};

/** Words for the host and the participant, per quiz state. Returns null when nothing is wrong. */
export function describeQuizStatus(status: QuizStatusInfo | null | undefined): Copy | null {
  if (!status) return null;
  const { availability: a, isHost } = status;
  if (a.state === 'live') return null;

  if (isHost) {
    if (a.state === 'scheduled') {
      if (a.hasQuestions) return null;
      return {
        icon: 'alert-circle-outline',
        tone: 'warn',
        title: 'Your quiz has no questions yet',
        body: 'Add the questions before the start time so participants can begin right away. If the quiz starts empty it goes on hold after 10 minutes.',
        primary: { label: 'Add questions', action: 'add' },
      };
    }
    if (a.state === 'preparing') {
      return {
        icon: 'time-outline',
        tone: 'warn',
        title: 'Quiz started — questions missing',
        body: 'Participants are waiting. Add your questions within a few minutes, or the quiz goes on hold.',
        primary: { label: 'Add questions', action: 'add' },
      };
    }
    if (a.readyToRelease) {
      return {
        icon: 'play-circle-outline',
        tone: 'ready',
        title: 'Questions ready — release the quiz',
        body: 'Participants are waiting. Releasing opens the quiz for everyone, and the end time moves out by the delay so nobody loses time.',
        primary: { label: 'Release quiz', action: 'release' },
        secondary: { label: 'Edit questions', action: 'add' },
      };
    }
    return {
      icon: 'pause-circle-outline',
      tone: 'warn',
      title: 'Quiz on hold — add the questions',
      body: 'Participants are waiting. Add the questions, save, then release the quiz. The end time moves out by the delay so nobody loses time.',
      primary: { label: 'Add questions', action: 'add' },
    };
  }

  if (a.state === 'preparing') {
    return {
      icon: 'hourglass-outline',
      tone: 'info',
      title: 'Quiz starting soon',
      body: a.message,
    };
  }
  if (a.state === 'on_hold') {
    return {
      icon: 'pause-circle-outline',
      tone: 'info',
      title: 'Quiz on hold',
      body: a.message,
    };
  }
  return null;
}

export default function QuizStatusBanner({
  status,
  isDark,
  ink,
  muted,
  onAddQuestions,
  onRelease,
  releasing,
}: Props) {
  const copy = describeQuizStatus(status);
  if (!copy) return null;
  const warn = copy.tone === 'warn';
  const ready = copy.tone === 'ready';
  const accent = warn ? EVENT_ACCENT.gold : EVENT_ACCENT.green;
  const bg = warn
    ? isDark
      ? 'rgba(251,191,36,0.10)'
      : 'rgba(251,191,36,0.14)'
    : isDark
      ? 'rgba(80,200,120,0.10)'
      : 'rgba(80,200,120,0.12)';
  const border = warn ? 'rgba(251,191,36,0.4)' : EVENT_ACCENT.hairline;
  const run = (action: 'add' | 'release') => (action === 'release' ? onRelease() : onAddQuestions());

  return (
    <View style={[styles.card, { backgroundColor: bg, borderColor: border }]}>
      <View style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: `${accent}26` }]}>
          <Ionicons name={copy.icon} size={20} color={accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: ink }]}>{copy.title}</Text>
          <Text style={[styles.body, { color: muted }]}>{copy.body}</Text>
        </View>
      </View>
      {copy.primary || copy.secondary ? (
        <View style={styles.actions}>
          {copy.primary ? (
            <TouchableOpacity
              onPress={() => run(copy.primary!.action)}
              disabled={releasing}
              activeOpacity={0.85}
              style={[
                styles.btn,
                { backgroundColor: ready ? EVENT_ACCENT.green : accent, opacity: releasing ? 0.7 : 1 },
              ]}
              accessibilityRole="button"
            >
              {releasing && copy.primary.action === 'release' ? (
                <ActivityIndicator color="#052E16" />
              ) : (
                <Text style={styles.btnText}>{copy.primary.label}</Text>
              )}
            </TouchableOpacity>
          ) : null}
          {copy.secondary ? (
            <TouchableOpacity
              onPress={() => run(copy.secondary!.action)}
              activeOpacity={0.85}
              style={[styles.btn, styles.btnGhost, { borderColor: border }]}
              accessibilityRole="button"
            >
              <Text style={[styles.btnText, { color: ink }]}>{copy.secondary.label}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 14, gap: 12 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800', marginBottom: 3 },
  body: { fontSize: 12.5, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, minHeight: 42, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1 },
  btnText: { color: '#052E16', fontWeight: '800', fontSize: 14 },
});
