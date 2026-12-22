import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  listQuizQuestions,
  upsertQuizQuestions,
  uploadQuizImage,
  type QuizAvailability,
  type QuizQuestionInput,
} from '../../../services/community';
import { useTheme } from '../../../context/ThemeContext';
import { EVENT_ACCENT, eventThemeColors } from './eventUi';
import QuizImageZoomModal from './QuizImageZoomModal';
import QuizQuestionImage, { QUIZ_IMAGE_TIP } from './QuizQuestionImage';

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

type Draft = {
  _id?: string;
  prompt: string;
  imageKey: string;
  imagePreview: string;
  options: string[];
  /** Host must tap a letter — null until explicitly chosen. */
  correctKey: string | null;
};

const emptyDraft = (): Draft => ({
  prompt: '',
  imageKey: '',
  imagePreview: '',
  options: ['', '', '', ''],
  correctKey: null,
});

type Props = {
  visible: boolean;
  eventId: string | null;
  eventTitle?: string;
  onClose: () => void;
  /** Called after questions were saved successfully. */
  onSaved?: (count: number, availability?: QuizAvailability) => void;
};

export default function QuizQuestionEditorModal({
  visible,
  eventId,
  eventTitle,
  onClose,
  onSaved,
}: Props) {
  const { theme, isDark } = useTheme();
  const C = useMemo(() => eventThemeColors(theme, isDark), [theme, isDark]);
  const inputBg = isDark ? 'rgba(0,0,0,0.25)' : 'rgba(15,23,42,0.04)';
  const keyDotBg = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';
  const footerBg = isDark ? '#020605' : theme.colors.background;

  const [drafts, setDrafts] = useState<Draft[]>([emptyDraft()]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [canEdit, setCanEdit] = useState(true);
  const [availability, setAvailability] = useState<QuizAvailability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [zoomUri, setZoomUri] = useState('');

  const load = useCallback(async () => {
    if (!eventId) return;
    setLoading(true);
    setError(null);
    setPreviewOpen(false);
    setZoomUri('');
    try {
      const res = await listQuizQuestions(eventId);
      setCanEdit(res.canEdit !== false);
      setAvailability(res.availability || null);
      const mapped: Draft[] = (res.questions || []).map((q) => {
        const options = OPTION_KEYS.map(
          (k) => q.options?.find((o) => o.key === k)?.text || ''
        );
        const correctKey =
          q.correctKey && OPTION_KEYS.includes(q.correctKey as never) ? q.correctKey : null;
        return {
          _id: q._id,
          prompt: q.prompt || '',
          imageKey: q.imageKey || '',
          imagePreview: q.imageUrl || '',
          options,
          correctKey,
        };
      });
      setDrafts(mapped.length ? mapped : [emptyDraft()]);
    } catch (e: any) {
      setError(e?.message || 'Could not load questions');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (visible && eventId) void load();
    if (!visible) {
      setPreviewOpen(false);
      setZoomUri('');
    }
  }, [visible, eventId, load]);

  const patch = (idx: number, next: Partial<Draft>) =>
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== idx) return d;
        const merged = { ...d, ...next };
        if (next.options) {
          const marked = merged.correctKey;
          if (marked) {
            const oi = OPTION_KEYS.indexOf(marked as (typeof OPTION_KEYS)[number]);
            if (oi >= 0 && !String(next.options[oi] || '').trim()) {
              merged.correctKey = null;
            }
          }
        }
        return merged;
      })
    );

  const buildPayload = (): QuizQuestionInput[] | null => {
    const payload: QuizQuestionInput[] = [];
    for (let i = 0; i < drafts.length; i += 1) {
      const d = drafts[i];
      const options = OPTION_KEYS.map((key, oi) => ({ key, text: d.options[oi].trim() })).filter(
        (o) => o.text
      );
      if (!d.prompt.trim()) {
        setError(`Question ${i + 1}: add the question text.`);
        return null;
      }
      if (options.length < 2) {
        setError(`Question ${i + 1}: fill at least two options.`);
        return null;
      }
      if (!d.correctKey) {
        setError(`Question ${i + 1}: tap a letter (A–D) to mark the correct answer.`);
        return null;
      }
      if (!options.some((o) => o.key === d.correctKey)) {
        setError(`Question ${i + 1}: the correct answer must have text.`);
        return null;
      }
      payload.push({
        ...(d._id ? { _id: d._id } : {}),
        prompt: d.prompt.trim(),
        imageKey: d.imageKey.trim(),
        imageUrl: d.imageKey.trim(),
        options,
        correctKey: d.correctKey,
      });
    }
    return payload;
  };

  const openPreview = () => {
    setError(null);
    if (canEdit) {
      const payload = buildPayload();
      if (!payload) return;
    }
    setPreviewOpen(true);
  };

  const save = async () => {
    if (!eventId || saving) return;
    const payload = buildPayload();
    if (!payload) {
      setPreviewOpen(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await upsertQuizQuestions(eventId, payload);
      onSaved?.(res?.count ?? payload.length, res?.availability);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not save questions');
      setPreviewOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const pickImage = async (idx: number) => {
    if (!eventId || !canEdit || uploadingIdx !== null) return;
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow photo library access to upload a quiz image.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        presentationStyle: ImagePicker.UIImagePickerPresentationStyle.FULL_SCREEN,
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const localUri = result.assets[0].uri;
      setUploadingIdx(idx);
      setError(null);
      const up = await uploadQuizImage(eventId, localUri);
      if (!up?.storageKey) throw new Error('Upload did not return a storage key');
      patch(idx, { imageKey: up.storageKey, imagePreview: up.signedUrl || localUri });
    } catch (e: any) {
      setError(e?.message || 'Could not upload image');
    } finally {
      setUploadingIdx(null);
    }
  };

  const removeQuestion = (idx: number) => {
    if (drafts.length <= 1) {
      setDrafts([emptyDraft()]);
      return;
    }
    Alert.alert('Remove question?', `Question ${idx + 1} will be removed from this draft.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => setDrafts((prev) => prev.filter((_, i) => i !== idx)),
      },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.safe, { backgroundColor: C.bg }]} edges={['top', 'bottom']}>
        <View
          style={[
            styles.topBar,
            { borderBottomColor: C.hairline },
          ]}
        >
          <TouchableOpacity
            onPress={previewOpen ? () => setPreviewOpen(false) : onClose}
            hitSlop={10}
            accessibilityLabel={previewOpen ? 'Back to edit' : 'Close'}
          >
            <Ionicons name={previewOpen ? 'chevron-back' : 'close'} size={24} color={C.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: C.ink }]}>
              {previewOpen ? 'Quiz preview' : 'Quiz questions'}
            </Text>
            {eventTitle ? (
              <Text style={[styles.sub, { color: C.muted }]} numberOfLines={1}>
                {eventTitle}
              </Text>
            ) : null}
          </View>
          <Text style={styles.count}>{drafts.length}</Text>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={EVENT_ACCENT.green} />
          </View>
        ) : (
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              contentContainerStyle={{ padding: 16, paddingBottom: 120, gap: 14 }}
              keyboardShouldPersistTaps="handled"
            >
              {!canEdit ? (
                <View style={styles.lockedBanner}>
                  <Ionicons name="lock-closed-outline" size={16} color={EVENT_ACCENT.gold} />
                  <Text style={[styles.lockedText, { color: isDark ? EVENT_ACCENT.gold : '#B45309' }]}>
                    The quiz is live — questions can no longer be edited.
                  </Text>
                </View>
              ) : null}
              {canEdit && availability && (availability.state === 'on_hold' || availability.state === 'preparing') ? (
                <View style={styles.lockedBanner}>
                  <Ionicons name="pause-circle-outline" size={16} color={EVENT_ACCENT.gold} />
                  <Text style={[styles.lockedText, { color: isDark ? EVENT_ACCENT.gold : '#B45309' }]}>
                    Participants are waiting. Add your questions and save, then release the quiz.
                  </Text>
                </View>
              ) : null}
              {canEdit ? (
                <Text style={[styles.hint, { color: C.muted }]}>
                  {previewOpen
                    ? 'This is how participants will see the quiz. Tap an image to zoom, then save when it looks right.'
                    : 'Add an image to a question if you like (optional). Tap A–D to mark the correct answer, then preview the quiz before saving. You can edit until the quiz goes live.'}
                </Text>
              ) : null}

              {previewOpen
                ? drafts.map((d, idx) => (
                    <View
                      key={d._id || `preview-${idx}`}
                      style={[
                        styles.card,
                        {
                          backgroundColor: C.surfaceStrong,
                          borderColor: C.hairline,
                        },
                      ]}
                    >
                      <Text style={[styles.cardTitle, { color: C.ink }]}>
                        Question {idx + 1} of {drafts.length}
                      </Text>
                      {d.imagePreview ? (
                        <TouchableOpacity
                          activeOpacity={0.9}
                          onPress={() => setZoomUri(d.imagePreview)}
                          accessibilityLabel={`Zoom question ${idx + 1} image`}
                        >
                          <QuizQuestionImage
                            uri={d.imagePreview}
                            style={styles.previewImage}
                          />
                          <View style={styles.zoomChip}>
                            <Ionicons name="expand-outline" size={14} color="#fff" />
                            <Text style={styles.zoomChipText}>Tap to zoom</Text>
                          </View>
                        </TouchableOpacity>
                      ) : null}
                      <Text style={[styles.previewPrompt, { color: C.ink }]}>{d.prompt.trim()}</Text>
                      {OPTION_KEYS.map((key, oi) => {
                        const text = d.options[oi].trim();
                        if (!text) return null;
                        const correct = d.correctKey === key;
                        return (
                          <View
                            key={key}
                            style={[
                              styles.previewOption,
                              {
                                borderColor: correct ? EVENT_ACCENT.green : C.hairline,
                                backgroundColor: correct
                                  ? 'rgba(80,200,120,0.12)'
                                  : inputBg,
                              },
                            ]}
                          >
                            <View
                              style={[
                                styles.keyDot,
                                { backgroundColor: correct ? EVENT_ACCENT.green : keyDotBg },
                              ]}
                            >
                              <Text style={[styles.keyText, { color: correct ? '#042F2E' : C.ink }]}>
                                {key}
                              </Text>
                            </View>
                            <Text style={[styles.previewOptionText, { color: C.ink }]}>{text}</Text>
                            {correct ? (
                              <Ionicons name="checkmark-circle" size={20} color={EVENT_ACCENT.green} />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ))
                : drafts.map((d, idx) => (
                    <View
                      key={d._id || idx}
                      style={[
                        styles.card,
                        {
                          backgroundColor: C.surfaceStrong,
                          borderColor: C.hairline,
                        },
                      ]}
                    >
                      <View style={styles.cardHead}>
                        <Text style={[styles.cardTitle, { color: C.ink }]}>Question {idx + 1}</Text>
                        {canEdit ? (
                          <TouchableOpacity onPress={() => removeQuestion(idx)} hitSlop={8}>
                            <Ionicons name="trash-outline" size={18} color="#F87171" />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      <TextInput
                        value={d.prompt}
                        onChangeText={(t) => patch(idx, { prompt: t })}
                        editable={canEdit}
                        placeholder="Type the question"
                        placeholderTextColor={C.muted}
                        multiline
                        maxLength={2000}
                        style={[
                          styles.input,
                          {
                            color: C.ink,
                            borderColor: C.hairline,
                            backgroundColor: inputBg,
                            minHeight: 64,
                            textAlignVertical: 'top',
                          },
                        ]}
                      />
                      {d.imagePreview || d.imageKey ? (
                        <View
                          style={[
                            styles.imageCard,
                            { borderColor: C.hairline, backgroundColor: inputBg },
                          ]}
                        >
                          {d.imagePreview ? (
                            <TouchableOpacity
                              activeOpacity={0.9}
                              onPress={() => setZoomUri(d.imagePreview)}
                              accessibilityLabel={`Zoom question ${idx + 1} image`}
                            >
                              <QuizQuestionImage uri={d.imagePreview} style={styles.thumb} />
                            </TouchableOpacity>
                          ) : (
                            <View style={[styles.thumb, styles.thumbFallback]}>
                              <Ionicons name="image-outline" size={22} color={C.muted} />
                              <Text style={[styles.uploadHint, { color: C.muted }]}>Image saved</Text>
                            </View>
                          )}
                          <View style={styles.imageActions}>
                            <TouchableOpacity
                              onPress={() => d.imagePreview && setZoomUri(d.imagePreview)}
                              disabled={!d.imagePreview}
                              style={styles.imageActionBtn}
                            >
                              <Ionicons name="expand-outline" size={16} color={C.ink} />
                              <Text style={[styles.imageActionText, { color: C.ink }]}>Zoom</Text>
                            </TouchableOpacity>
                            {canEdit ? (
                              <TouchableOpacity
                                onPress={() => void pickImage(idx)}
                                disabled={uploadingIdx !== null}
                                style={styles.imageActionBtn}
                              >
                                {uploadingIdx === idx ? (
                                  <ActivityIndicator size="small" color={EVENT_ACCENT.green} />
                                ) : (
                                  <Ionicons name="image-outline" size={16} color={EVENT_ACCENT.green} />
                                )}
                                <Text style={[styles.imageActionText, { color: EVENT_ACCENT.green }]}>
                                  {uploadingIdx === idx ? 'Uploading…' : 'Replace'}
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                            {canEdit ? (
                              <TouchableOpacity
                                onPress={() => patch(idx, { imageKey: '', imagePreview: '' })}
                                disabled={uploadingIdx !== null}
                                style={styles.imageActionBtn}
                                accessibilityLabel={`Remove image from question ${idx + 1}`}
                              >
                                <Ionicons name="trash-outline" size={16} color="#EF4444" />
                                <Text style={[styles.imageActionText, { color: '#EF4444' }]}>Remove</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                        </View>
                      ) : (
                        <TouchableOpacity
                          disabled={!canEdit || uploadingIdx !== null}
                          onPress={() => void pickImage(idx)}
                          style={[
                            styles.uploadBox,
                            { borderColor: C.hairline, backgroundColor: inputBg },
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Upload image for question ${idx + 1}`}
                        >
                          {uploadingIdx === idx ? (
                            <ActivityIndicator color={EVENT_ACCENT.green} />
                          ) : (
                            <Ionicons name="image-outline" size={22} color={EVENT_ACCENT.green} />
                          )}
                          <Text style={[styles.uploadTitle, { color: C.ink }]}>
                            {uploadingIdx === idx ? 'Uploading image…' : 'Upload question image'}
                          </Text>
                          <Text style={[styles.uploadHint, { color: C.muted }]}>Optional</Text>
                          <Text style={[styles.uploadHint, { color: C.muted, textAlign: 'center', fontWeight: '500' }]}>
                            {QUIZ_IMAGE_TIP}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {OPTION_KEYS.map((key, oi) => {
                        const correct = d.correctKey === key;
                        return (
                          <View key={key} style={styles.optionRow}>
                            <TouchableOpacity
                              disabled={!canEdit}
                              onPress={() => patch(idx, { correctKey: key })}
                              style={[
                                styles.keyDot,
                                { backgroundColor: keyDotBg },
                                correct ? { backgroundColor: EVENT_ACCENT.green } : null,
                              ]}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: correct, disabled: !canEdit }}
                              accessibilityLabel={`Mark option ${key} correct`}
                            >
                              <Text
                                style={[
                                  styles.keyText,
                                  { color: correct ? '#042F2E' : C.ink },
                                ]}
                              >
                                {key}
                              </Text>
                            </TouchableOpacity>
                            <TextInput
                              value={d.options[oi]}
                              onChangeText={(t) =>
                                patch(idx, {
                                  options: d.options.map((o, i) => (i === oi ? t : o)),
                                })
                              }
                              editable={canEdit}
                              placeholder={`Option ${key}`}
                              placeholderTextColor={C.muted}
                              maxLength={500}
                              style={[
                                styles.input,
                                {
                                  flex: 1,
                                  marginBottom: 0,
                                  color: C.ink,
                                  borderColor: C.hairline,
                                  backgroundColor: inputBg,
                                },
                              ]}
                            />
                            {correct ? (
                              <Ionicons name="checkmark-circle" size={20} color={EVENT_ACCENT.green} />
                            ) : null}
                          </View>
                        );
                      })}
                      <Text style={[styles.correctHint, { color: C.muted }]}>
                        {d.correctKey
                          ? `Correct answer: ${d.correctKey} — tap another letter to change.`
                          : 'Tap a letter (A–D) to mark the correct answer.'}
                      </Text>
                    </View>
                  ))}

              {canEdit && !previewOpen ? (
                <TouchableOpacity
                  onPress={() => setDrafts((prev) => [...prev, emptyDraft()])}
                  style={[styles.addBtn, { borderColor: 'rgba(80,200,120,0.5)' }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="add-circle-outline" size={18} color={EVENT_ACCENT.green} />
                  <Text style={[styles.addBtnText, { color: EVENT_ACCENT.green }]}>
                    Add question
                  </Text>
                </TouchableOpacity>
              ) : null}

              {error ? <Text style={styles.error}>{error}</Text> : null}
            </ScrollView>
          </KeyboardAvoidingView>
        )}

        {!loading ? (
          <View
            style={[
              styles.footer,
              { backgroundColor: footerBg, borderTopColor: C.hairline },
            ]}
          >
            {previewOpen ? (
              <View style={styles.footerRow}>
                <TouchableOpacity
                  onPress={() => setPreviewOpen(false)}
                  style={[styles.secondaryBtn, { borderColor: C.hairline }]}
                >
                  <Text style={[styles.secondaryText, { color: C.ink }]}>
                    {canEdit ? 'Back to edit' : 'Close preview'}
                  </Text>
                </TouchableOpacity>
                {canEdit ? (
                  <TouchableOpacity
                    onPress={() => void save()}
                    disabled={saving || uploadingIdx !== null}
                    activeOpacity={0.88}
                    style={[styles.saveBtn, { flex: 1 }, saving ? { opacity: 0.7 } : null]}
                  >
                    {saving ? <ActivityIndicator color="#042F2E" /> : null}
                    <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save questions'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : (
              <TouchableOpacity
                onPress={openPreview}
                disabled={uploadingIdx !== null}
                activeOpacity={0.88}
                style={[styles.saveBtn, uploadingIdx !== null ? { opacity: 0.7 } : null]}
              >
                <Text style={styles.saveText}>Preview quiz</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : null}
      </SafeAreaView>
      <QuizImageZoomModal visible={!!zoomUri} uri={zoomUri} onClose={() => setZoomUri('')} />
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontWeight: '800', fontSize: 18 },
  sub: { fontSize: 12, marginTop: 1 },
  count: {
    color: '#042F2E',
    backgroundColor: EVENT_ACCENT.green,
    fontWeight: '800',
    minWidth: 26,
    textAlign: 'center',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 12, lineHeight: 18 },
  lockedBanner: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(251,191,36,0.12)',
  },
  lockedText: { fontSize: 12, flex: 1, lineHeight: 17 },
  card: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    gap: 10,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontWeight: '800', fontSize: 14 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  imageCard: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  thumb: { width: '100%' },
  thumbFallback: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  imageActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  imageActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  imageActionText: { fontSize: 13, fontWeight: '700' },
  uploadBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 18,
  },
  uploadTitle: { fontWeight: '800', fontSize: 14 },
  uploadHint: { fontSize: 11, fontWeight: '600' },
  previewImage: { width: '100%', borderRadius: 14 },
  zoomChip: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  zoomChipText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  previewPrompt: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  previewOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  previewOptionText: { flex: 1, fontSize: 14, fontWeight: '600' },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  keyDot: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontWeight: '800' },
  correctHint: { fontSize: 11 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  addBtnText: { fontWeight: '800' },
  error: { color: '#F87171', fontSize: 13, fontWeight: '600' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 16,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  secondaryBtn: {
    minHeight: 50,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { fontWeight: '800', fontSize: 14 },
  saveBtn: {
    minHeight: 50,
    borderRadius: 999,
    backgroundColor: EVENT_ACCENT.green,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  saveText: { color: '#042F2E', fontWeight: '800', fontSize: 16 },
});
