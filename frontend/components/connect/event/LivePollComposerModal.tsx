import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createLivePoll, uploadPollImage, type LivePoll } from '../../../services/community';
import { useTheme } from '../../../context/ThemeContext';
import { EVENT_ACCENT, eventThemeColors } from './eventUi';

const KEYS = ['A', 'B', 'C', 'D'] as const;
const QUESTION_MAX = 140;
const OPTION_MAX = 60;
const TIMERS: { label: string; value: number | null }[] = [
  { label: 'No limit', value: null },
  { label: '1 min', value: 60 },
  { label: '3 min', value: 180 },
  { label: '5 min', value: 300 },
  { label: '10 min', value: 600 },
];

type Row = { text: string; imageKey: string; preview: string };
const blank = (): Row => ({ text: '', imageKey: '', preview: '' });

type Props = {
  visible: boolean;
  eventId: string;
  eventTitle?: string;
  onClose: () => void;
  onLaunched: (poll: LivePoll) => void;
};

export default function LivePollComposerModal({ visible, eventId, eventTitle, onClose, onLaunched }: Props) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const C = useMemo(() => eventThemeColors(theme, isDark), [theme, isDark]);
  const inputBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.04)';

  const [question, setQuestion] = useState('');
  const [rows, setRows] = useState<Row[]>([blank(), blank()]);
  const [duration, setDuration] = useState<number | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filled = rows.filter((r) => r.text.trim());
  const valid = question.trim().length > 0 && filled.length >= 2 && uploading === null;

  const patch = (i: number, p: Partial<Row>) =>
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...p } : r)));

  const reset = () => {
    setQuestion('');
    setRows([blank(), blank()]);
    setDuration(null);
    setError(null);
  };

  const close = () => {
    if (launching) return;
    onClose();
  };

  const pickImage = async (i: number) => {
    if (uploading !== null) return;
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow photo library access to add an image.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        presentationStyle: ImagePicker.UIImagePickerPresentationStyle.FULL_SCREEN,
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: true,
        aspect: [1, 1],
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const uri = result.assets[0].uri;
      setUploading(i);
      setError(null);
      const up = await uploadPollImage(eventId, uri);
      if (!up?.storageKey) throw new Error('Upload did not return a storage key');
      patch(i, { imageKey: up.storageKey, preview: up.signedUrl || uri });
    } catch (e: any) {
      setError(e?.userMessage || e?.message || 'Could not upload the image');
    } finally {
      setUploading(null);
    }
  };

  const launch = async () => {
    if (!valid || launching) return;
    setLaunching(true);
    setError(null);
    try {
      const res = await createLivePoll(eventId, {
        question: question.trim(),
        options: filled.map((r) => ({ text: r.text.trim(), imageKey: r.imageKey || undefined })),
        durationSec: duration,
      });
      onLaunched(res.poll);
      reset();
      onClose();
    } catch (e: any) {
      setError(e?.userMessage || e?.message || 'Could not start the poll');
    } finally {
      setLaunching(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={[styles.root, { backgroundColor: C.bg }]}>
        <View style={[styles.header, { borderBottomColor: C.hairline }]}>
          <TouchableOpacity onPress={close} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={24} color={C.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: C.ink }]}>Start a live poll</Text>
            {eventTitle ? (
              <Text style={[styles.sub, { color: C.muted }]} numberOfLines={1}>
                {eventTitle}
              </Text>
            ) : null}
          </View>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={{ padding: 16, paddingBottom: 130, gap: 18 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ gap: 8 }}>
              <Text style={[styles.label, { color: C.muted }]}>QUESTION</Text>
              <TextInput
                value={question}
                onChangeText={(t) => setQuestion(t.slice(0, QUESTION_MAX))}
                placeholder="Which logo do you like more?"
                placeholderTextColor={C.muted}
                multiline
                style={[styles.questionInput, { color: C.ink, backgroundColor: inputBg }]}
              />
              <Text style={[styles.counter, { color: C.muted }]}>
                {question.length}/{QUESTION_MAX}
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <Text style={[styles.label, { color: C.muted }]}>OPTIONS</Text>
              {rows.map((r, i) => (
                <View key={i} style={[styles.optionRow, { backgroundColor: inputBg }]}>
                  <TouchableOpacity
                    onPress={() => void pickImage(i)}
                    style={[styles.thumb, { borderColor: C.hairline }]}
                    accessibilityLabel={`Add image to option ${KEYS[i]}`}
                  >
                    {uploading === i ? (
                      <ActivityIndicator color={EVENT_ACCENT.green} />
                    ) : r.preview ? (
                      <Image source={{ uri: r.preview }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    ) : (
                      <Ionicons name="image-outline" size={20} color={C.muted} />
                    )}
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.optKey, { color: EVENT_ACCENT.green }]}>{KEYS[i]}</Text>
                    <TextInput
                      value={r.text}
                      onChangeText={(t) => patch(i, { text: t.slice(0, OPTION_MAX) })}
                      placeholder={i === 0 ? 'Logo A' : i === 1 ? 'Logo B' : `Option ${KEYS[i]}`}
                      placeholderTextColor={C.muted}
                      style={[styles.optInput, { color: C.ink }]}
                    />
                  </View>
                  {r.preview ? (
                    <TouchableOpacity onPress={() => patch(i, { imageKey: '', preview: '' })} hitSlop={8}>
                      <Ionicons name="close-circle" size={18} color={C.muted} />
                    </TouchableOpacity>
                  ) : null}
                  {rows.length > 2 ? (
                    <TouchableOpacity
                      onPress={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}
                      hitSlop={8}
                      accessibilityLabel={`Remove option ${KEYS[i]}`}
                    >
                      <Ionicons name="trash-outline" size={18} color={C.muted} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
              {rows.length < KEYS.length ? (
                <TouchableOpacity
                  onPress={() => setRows((rs) => [...rs, blank()])}
                  style={[styles.addBtn, { borderColor: C.hairline }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="add" size={18} color={EVENT_ACCENT.green} />
                  <Text style={[styles.addText, { color: EVENT_ACCENT.green }]}>Add option</Text>
                </TouchableOpacity>
              ) : null}
              <Text style={[styles.tip, { color: C.muted }]}>
                Images are optional — square pictures look best and show as small thumbnails.
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <Text style={[styles.label, { color: C.muted }]}>OPEN FOR</Text>
              <View style={styles.chips}>
                {TIMERS.map((t) => {
                  const on = duration === t.value;
                  return (
                    <TouchableOpacity
                      key={t.label}
                      onPress={() => setDuration(t.value)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: on ? EVENT_ACCENT.green : inputBg,
                          borderColor: on ? EVENT_ACCENT.green : 'transparent',
                        },
                      ]}
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.chipText, { color: on ? '#052E16' : C.ink }]}>{t.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.tip, { color: C.muted }]}>
                Everyone in the event chats is notified. You can end the poll any time.
              </Text>
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}
          </ScrollView>
        </KeyboardAvoidingView>

        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, 12), backgroundColor: C.bg, borderTopColor: C.hairline },
          ]}
        >
          <TouchableOpacity
            onPress={() => void launch()}
            disabled={!valid || launching}
            activeOpacity={0.88}
            accessibilityRole="button"
            accessibilityLabel="Launch poll"
            style={{ opacity: valid && !launching ? 1 : 0.45 }}
          >
            <LinearGradient
              colors={['#34D399', '#50C878']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.launch}
            >
              {launching ? (
                <ActivityIndicator color="#052E16" />
              ) : (
                <>
                  <Ionicons name="radio-outline" size={18} color="#052E16" />
                  <Text style={styles.launchText}>Launch poll</Text>
                </>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 18, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 1 },
  label: { fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  questionInput: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, fontWeight: '600', minHeight: 72, textAlignVertical: 'top' },
  counter: { fontSize: 11, textAlign: 'right' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, padding: 10 },
  thumb: { width: 52, height: 52, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  optKey: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  optInput: { fontSize: 16, fontWeight: '600', paddingVertical: 2 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', paddingVertical: 12 },
  addText: { fontSize: 14, fontWeight: '700' },
  tip: { fontSize: 12, lineHeight: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: '700' },
  error: { color: '#EF4444', fontSize: 13, fontWeight: '600' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  launch: { height: 54, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  launchText: { color: '#052E16', fontSize: 16, fontWeight: '800' },
});
