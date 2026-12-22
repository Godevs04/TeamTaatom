import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ChatMessageText from './ChatMessageText';

type Parsed = {
  title: string;
  subject: string;
  rows: { label: string; value: string }[];
  notes: string[];
  footer: string;
};

const ROW_RE = /^([A-Za-z][A-Za-z ]{0,22}): (.+)$/;

/** Event/quiz announcements are "Title · Subject" + "Label: value" rows + "— name". */
export function parseSystemMessage(text: string): Parsed | null {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2 || !lines[0].includes(' · ')) return null;
  const [title, ...rest] = lines[0].split(' · ');
  const out: Parsed = { title: title.trim(), subject: rest.join(' · ').trim(), rows: [], notes: [], footer: '' };
  for (const line of lines.slice(1)) {
    if (line.startsWith('— ')) out.footer = line.slice(2);
    else {
      const m = ROW_RE.exec(line);
      if (m) out.rows.push({ label: m[1], value: m[2] });
      else out.notes.push(line);
    }
  }
  return out;
}

function toneFor(title: string): string {
  if (/cancel/i.test(title)) return '#EF4444';
  if (/poll/i.test(title)) return '#50C878';
  if (/live|hold/i.test(title)) return '#F59E0B';
  return '#50C878';
}

type Props = { text: string; isDark: boolean; ink: string; muted: string };

export default function SystemMessageCard({ text, isDark, ink, muted }: Props) {
  const parsed = parseSystemMessage(text);
  const hairline = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

  if (!parsed) {
    return (
      <View style={styles.wrap}>
        <ChatMessageText
          text={String(text || '')}
          style={{ fontSize: 12, color: muted, textAlign: 'center', paddingHorizontal: 12, paddingVertical: 4 }}
        />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.card,
          { borderColor: hairline, backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' },
        ]}
      >
        <View style={styles.head}>
          <View style={[styles.dot, { backgroundColor: toneFor(parsed.title) }]} />
          <Text style={[styles.title, { color: ink }]} numberOfLines={2}>
            {parsed.title}
            {parsed.subject ? <Text style={{ color: muted, fontWeight: '500' }}>{`  ${parsed.subject}`}</Text> : null}
          </Text>
        </View>
        {parsed.rows.map((row, i) => {
          const parts = row.value.split(' → ');
          const changed = parts.length === 2;
          return (
            <View key={`${row.label}-${i}`} style={styles.row}>
              <Text style={[styles.label, { color: muted }]}>{row.label}</Text>
              <Text style={[styles.value, { color: ink }]}>
                {changed ? (
                  <>
                    <Text style={{ color: muted, textDecorationLine: 'line-through' }}>{parts[0]}</Text>
                    <Text style={{ color: muted }}>{'  →  '}</Text>
                    <Text style={{ fontWeight: '700' }}>{parts[1]}</Text>
                  </>
                ) : (
                  row.value
                )}
              </Text>
            </View>
          );
        })}
        {parsed.notes.map((n, i) => (
          <Text key={`n-${i}`} style={[styles.note, { color: muted }]}>
            {n}
          </Text>
        ))}
        {parsed.footer ? <Text style={[styles.footer, { color: muted }]}>{`Updated by ${parsed.footer}`}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 8, paddingHorizontal: 20 },
  card: { width: '100%', maxWidth: 420, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  title: { flex: 1, fontSize: 13, fontWeight: '700', letterSpacing: 0.1 },
  row: { flexDirection: 'row', gap: 10 },
  label: { width: 92, fontSize: 12 },
  value: { flex: 1, fontSize: 12.5, lineHeight: 18 },
  note: { fontSize: 12, lineHeight: 17 },
  footer: { fontSize: 11, marginTop: 2, opacity: 0.8 },
});
