import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getCommunityEvent,
  getQuizStatus,
  startQuizAttempt,
  submitQuizAttempt,
  type CommunityEvent,
  type QuizAttemptSummary,
  type QuizAvailability,
  type QuizQuestion,
} from '../../../../services/community';
import { connectEventPath } from '../../../../utils/connectRoutes';
import { optimizeMediaUrl } from '../../../../utils/optimizeMediaUrl';
import QuizBannerAds from '../../../../components/connect/event/QuizBannerAds';
import QuizImageZoomModal from '../../../../components/connect/event/QuizImageZoomModal';
import QuizQuestionImage from '../../../../components/connect/event/QuizQuestionImage';
import { EVENT_DARK as C, formatDurationMs } from '../../../../components/connect/event/eventUi';

/** Submit slightly before endsAt — the server rejects submissions after the window closes. */
const AUTO_SUBMIT_LEAD_MS = 2000;

type NativeScreenCapture = {
  preventScreenCapture?: () => Promise<void>;
  allowScreenCapture?: () => Promise<void>;
};

/** Null until the app is rebuilt with the native module. A missing module must not crash the quiz. */
const ScreenCapture =
  Platform.OS === 'web'
    ? null
    : requireOptionalNativeModule<NativeScreenCapture>('ExpoScreenCapture');

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Owns the 1s ticker so the quiz body never re-renders every second. */
const RemainingTimer = memo(function RemainingTimer({
  endsAtMs,
  onExpire,
  active,
}: {
  endsAtMs: number | null;
  onExpire: () => void;
  active: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const expiredRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const remaining = endsAtMs != null ? endsAtMs - now : null;

  useEffect(() => {
    if (!active || remaining == null || expiredRef.current) return;
    if (remaining <= AUTO_SUBMIT_LEAD_MS) {
      expiredRef.current = true;
      onExpireRef.current();
    }
  }, [active, remaining]);

  return (
    <View style={styles.timerPill}>
      <Ionicons name="time-outline" size={14} color={C.green} />
      <Text style={styles.timerText}>
        {remaining == null ? 'No time limit' : `${formatRemaining(remaining)} remaining`}
      </Text>
    </View>
  );
});

type Phase = 'loading' | 'error' | 'waiting' | 'running' | 'submitting' | 'done';

export default function ConnectEventQuizScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ eventId?: string | string[]; pageId?: string | string[] }>();
  const eventId = String(Array.isArray(params.eventId) ? params.eventId[0] : params.eventId || '');
  const pageIdParam = String(Array.isArray(params.pageId) ? params.pageId[0] : params.pageId || '');

  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  /** Quiz exists but is not open yet (starting soon / on hold). */
  const [waiting, setWaiting] = useState<QuizAvailability | null>(null);
  const [event, setEvent] = useState<CommunityEvent | null>(null);
  const [attempt, setAttempt] = useState<QuizAttemptSummary | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<QuizAttemptSummary | null>(null);
  const [zoomUri, setZoomUri] = useState('');
  const submittingRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const questionsRef = useRef(questions);
  questionsRef.current = questions;

  const storageKey = attempt?._id ? `quiz-answers:${eventId}:${attempt._id}` : null;

  useEffect(() => {
    setZoomUri('');
  }, [index]);

  const load = useCallback(async () => {
    if (!eventId) {
      setError('Event not found');
      setPhase('error');
      return;
    }
    setPhase('loading');
    setError(null);
    setWaiting(null);
    setReviewing(false);
    try {
      const [evRes, startRes] = await Promise.all([
        getCommunityEvent(eventId).catch(() => null),
        startQuizAttempt(eventId),
      ]);
      if (evRes?.event) setEvent(evRes.event);
      if (startRes.alreadyCompleted || startRes.attempt?.status === 'completed') {
        setResult(startRes.attempt);
        setPhase('done');
        return;
      }
      setAttempt(startRes.attempt);
      setQuestions(startRes.questions || []);
      // Restore locally saved answers if the app was closed mid-quiz.
      if (startRes.attempt?._id) {
        try {
          const raw = await AsyncStorage.getItem(`quiz-answers:${eventId}:${startRes.attempt._id}`);
          if (raw) {
            const saved = JSON.parse(raw) as {
              answers?: Record<string, string>;
              index?: number;
              reviewing?: boolean;
            };
            if (saved?.answers) setAnswers(saved.answers);
            if (typeof saved?.index === 'number') {
              setIndex(Math.max(0, Math.min((startRes.questions || []).length - 1, saved.index)));
            }
            if (saved?.reviewing) setReviewing(true);
          }
        } catch {
          /* ignore */
        }
      }
      setPhase('running');
    } catch (e: any) {
      // Not an error: the quiz may simply be starting soon or on hold. Ask the server which.
      try {
        const status = await getQuizStatus(eventId);
        const a = status.availability;
        if (a.state === 'preparing' || a.state === 'on_hold') {
          setWaiting(a);
          setPhase('waiting');
          return;
        }
      } catch {
        /* fall through to the generic error */
      }
      setError(typeof e?.message === 'string' ? e.message : 'Could not start the quiz');
      setPhase('error');
    }
  }, [eventId]);

  // While waiting for the host, re-check quietly and open the quiz the moment it is released.
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const timer = setInterval(async () => {
      try {
        const status = await getQuizStatus(eventId);
        if (status.availability.state === 'live') void load();
        else setWaiting(status.availability);
      } catch {
        /* keep waiting */
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [phase, eventId, load]);

  useEffect(() => {
    void load();
  }, [load]);

  // Persist progress locally so a crash / background kill doesn't lose answers.
  useEffect(() => {
    if (!storageKey || phase !== 'running') return;
    void AsyncStorage.setItem(storageKey, JSON.stringify({ answers, index, reviewing })).catch(() => {});
  }, [answers, index, reviewing, storageKey, phase]);

  const submit = useCallback(
    async (opts?: { auto?: boolean }) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setPhase('submitting');
      try {
        const payload = questionsRef.current
          .map((q) => ({
            questionId: String(q._id || ''),
            selectedKey: answersRef.current[String(q._id || '')] || '',
          }))
          .filter((a) => a.questionId && a.selectedKey);
        const res = await submitQuizAttempt(eventId, payload);
        setResult(res.attempt);
        setPhase('done');
        if (storageKey) void AsyncStorage.removeItem(storageKey).catch(() => {});
        if (opts?.auto) {
          Alert.alert('Time’s up', 'Your answers were submitted automatically.');
        }
      } catch (e: any) {
        submittingRef.current = false;
        setPhase('running');
        Alert.alert('Could not submit', e?.message || 'Try again in a moment.');
      }
    },
    [eventId, storageKey]
  );

  const confirmExit = useCallback(() => {
    if (reviewing) {
      setReviewing(false);
      return true;
    }
    if (phase !== 'running') {
      router.back();
      return true;
    }
    Alert.alert(
      'Leave the quiz?',
      'Your timer keeps running while you’re away. Your answers are saved on this device — you can come back before the event ends.',
      [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => router.back() },
      ]
    );
    return true;
  }, [phase, reviewing, router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', confirmExit);
    return () => sub.remove();
  }, [confirmExit]);

  const quizActive = phase === 'running' || phase === 'submitting';

  useEffect(() => {
    if (!quizActive || !ScreenCapture?.preventScreenCapture || !ScreenCapture.allowScreenCapture) {
      return undefined;
    }
    void ScreenCapture.preventScreenCapture().catch(() => {});
    return () => {
      void ScreenCapture.allowScreenCapture?.().catch(() => {});
    };
  }, [quizActive]);

  const endsAtMs = useMemo(() => {
    const raw = event?.endsAt;
    const ms = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(ms) ? ms : null;
  }, [event?.endsAt]);

  const total = questions.length;
  const current = questions[index];
  const selected = current ? answers[String(current._id || '')] : undefined;
  const isLast = index >= total - 1;
  const pageId = pageIdParam || String(event?.connectPageId || event?.page?._id || '');

  const goToLeaderboard = () => {
    router.replace(connectEventPath(eventId, { pageId: pageId || null }) as never);
  };

  const answeredCount = questions.filter((q) => !!answers[String(q._id || '')]).length;
  const unansweredCount = Math.max(0, total - answeredCount);
  const firstUnanswered = questions.findIndex((q) => !answers[String(q._id || '')]);

  const openQuestion = (nextIndex: number) => {
    setReviewing(false);
    setIndex(Math.max(0, Math.min(total - 1, nextIndex)));
  };

  const goPrevious = () => {
    if (reviewing) {
      setReviewing(false);
      return;
    }
    setIndex((i) => Math.max(0, i - 1));
  };

  const goForward = () => {
    if (isLast) {
      setReviewing(true);
      return;
    }
    setIndex((i) => Math.min(total - 1, i + 1));
  };

  const confirmSubmit = () => {
    const message =
      unansweredCount > 0
        ? `${unansweredCount} question${unansweredCount === 1 ? '' : 's'} still unanswered. Submit anyway? You can’t change answers after submitting.`
        : 'You can’t change your answers after submitting.';
    Alert.alert('Submit quiz?', message, [
      { text: 'Review', style: 'cancel', onPress: () => setReviewing(true) },
      { text: 'Submit', onPress: () => void submit() },
    ]);
  };

  const header = (
    <View style={styles.topBar}>
      <TouchableOpacity
        onPress={confirmExit}
        hitSlop={10}
        style={styles.backBtn}
        accessibilityLabel="Back"
      >
        <Ionicons name="chevron-back" size={20} color="#fff" />
      </TouchableOpacity>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.topTitle} numberOfLines={1}>
          {event?.title || 'Quiz'}
        </Text>
        {event?.page?.name ? (
          <Text style={styles.topSub} numberOfLines={1}>
            {event.page.name}
          </Text>
        ) : null}
      </View>
    </View>
  );

  if (phase === 'loading') {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={styles.center}>
          <ActivityIndicator color={C.green} />
          <Text style={styles.muted}>Getting your questions ready…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'waiting') {
    const held = waiting?.state === 'on_hold';
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={styles.center}>
          <View style={styles.msgCard}>
            <Ionicons
              name={held ? 'pause-circle-outline' : 'hourglass-outline'}
              size={38}
              color={C.gold}
            />
            <Text style={styles.msgTitle}>{held ? 'Quiz on hold' : 'Quiz starting soon'}</Text>
            <Text style={styles.msgBody}>
              {waiting?.message ||
                'The host is getting the quiz ready. This page opens it automatically.'}
            </Text>
            <Text style={[styles.msgBody, { fontSize: 12 }]}>
              Keep this page open — we check every few seconds and will open the quiz the moment it
              is released.
            </Text>
            <TouchableOpacity style={styles.primary} onPress={() => void load()}>
              <Text style={styles.primaryText}>Check again</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 12 }}>
              <Text style={{ color: C.green, fontWeight: '700' }}>Go back</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'error') {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={styles.center}>
          <View style={styles.msgCard}>
            <Ionicons name="alert-circle-outline" size={34} color={C.gold} />
            <Text style={styles.msgTitle}>Can’t open the quiz</Text>
            <Text style={styles.msgBody}>{error}</Text>
            <TouchableOpacity style={styles.primary} onPress={() => void load()}>
              <Text style={styles.primaryText}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 12 }}>
              <Text style={{ color: C.green, fontWeight: '700' }}>Go back</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'done') {
    const correct = Number(result?.correctCount) || 0;
    const totalQ = Number(result?.totalQuestions) || total;
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <View style={styles.center}>
          <View style={styles.msgCard}>
            <Ionicons name="trophy" size={44} color={C.gold} />
            <Text style={styles.msgTitle}>Quiz completed</Text>
            <Text style={styles.score}>
              {correct}
              <Text style={styles.scoreOf}> / {totalQ}</Text>
            </Text>
            <Text style={styles.msgBody}>
              Time taken: {result?.durationMs != null ? formatDurationMs(result.durationMs) : '—'}
            </Text>
            <Text style={[styles.msgBody, { marginTop: 4 }]}>
              Ranked by correct answers, then fastest finish.
            </Text>
            <TouchableOpacity style={styles.primary} onPress={goToLeaderboard}>
              <Text style={styles.primaryText}>View leaderboard</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const imageUri = current?.imageUrl && /^https?:\/\//i.test(current.imageUrl) ? current.imageUrl : '';
  const progress = total ? answeredCount / total : 0;

  if (reviewing) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        {header}
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 16, gap: 14 }}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.progressCard}>
            <View style={styles.progressTop}>
              <Ionicons name="list-outline" size={20} color={C.gold} />
              <Text style={styles.progressTitle}>Review answers</Text>
              <RemainingTimer
                endsAtMs={endsAtMs}
                active={phase === 'running'}
                onExpire={() => void submit({ auto: true })}
              />
            </View>
            <Text style={styles.reviewSummary}>
              {answeredCount} answered · {unansweredCount} yet to answer
            </Text>
            <Text style={styles.captureNote}>Tap a question to open it and change the answer.</Text>
            {firstUnanswered >= 0 ? (
              <TouchableOpacity
                onPress={() => openQuestion(firstUnanswered)}
                accessibilityRole="button"
                accessibilityLabel="Go to first unanswered question"
              >
                <Text style={styles.reviewLink}>Go to first unanswered</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.reviewGrid}>
            {questions.map((q, questionIndex) => {
              const filled = !!answers[String(q._id || '')];
              const currentCell = questionIndex === index;
              return (
                <TouchableOpacity
                  key={String(q._id || questionIndex)}
                  onPress={() => openQuestion(questionIndex)}
                  style={[
                    styles.reviewCell,
                    filled ? styles.reviewCellOn : styles.reviewCellOff,
                    currentCell ? styles.reviewCellCurrent : null,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Question ${questionIndex + 1}, ${filled ? 'answered' : 'not answered'}${currentCell ? ', current' : ''}`}
                >
                  <Text style={[styles.reviewCellText, filled ? styles.reviewCellTextOn : null]}>
                    {questionIndex + 1}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.reviewCellOn]} />
              <Text style={styles.legendText}>Answered</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, styles.reviewCellOff]} />
              <Text style={styles.legendText}>Yet to answer</Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => setReviewing(false)}
            accessibilityRole="button"
            accessibilityLabel="Back to current question"
          >
            <Text style={[styles.reviewLink, { textAlign: 'center' }]}>Back to question {index + 1}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.88}
            onPress={confirmSubmit}
            disabled={phase === 'submitting'}
            accessibilityRole="button"
          >
            <LinearGradient
              colors={['#16A34A', '#059669']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.nextBtn}
            >
              {phase === 'submitting' ? <ActivityIndicator color="#fff" /> : null}
              <Text style={styles.nextText}>Submit quiz</Text>
              <Ionicons name="checkmark" size={18} color="#fff" />
            </LinearGradient>
          </TouchableOpacity>
        </ScrollView>
        <View style={[styles.bannerWrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <QuizBannerAds />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 16, gap: 14 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.progressCard}>
          <View style={styles.progressTop}>
            <Ionicons name="trophy" size={20} color={C.gold} />
            <Text style={styles.progressTitle}>
              Quiz – Question {index + 1} of {total}
            </Text>
            <RemainingTimer
              endsAtMs={endsAtMs}
              active={phase === 'running'}
              onExpire={() => void submit({ auto: true })}
            />
          </View>
          <View style={styles.track}>
            <LinearGradient
              colors={['#16A34A', '#50C878']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]}
            />
          </View>
          <View style={styles.progressMeta}>
            <Text style={styles.captureNote}>
              {answeredCount} answered · {unansweredCount} yet to answer
            </Text>
            <TouchableOpacity onPress={() => setReviewing(true)} accessibilityRole="button">
              <Text style={styles.reviewLink}>Review</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.captureNote}>
            {ScreenCapture?.preventScreenCapture
              ? 'Screenshots are off while this quiz is open.'
              : 'Keep this quiz on screen until you submit.'}
          </Text>
        </View>

        {imageUri ? (
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={() => setZoomUri(imageUri)}
            accessibilityRole="imagebutton"
            accessibilityLabel="Zoom question image"
          >
            <QuizQuestionImage
              uri={optimizeMediaUrl(imageUri, { width: 1200 })}
              style={styles.image}
              backgroundColor="#0B2A28"
            />
            <View style={styles.zoomChip}>
              <Ionicons name="expand-outline" size={14} color="#fff" />
              <Text style={styles.zoomChipText}>Tap to zoom</Text>
            </View>
          </TouchableOpacity>
        ) : null}

        <Text style={styles.prompt}>{current?.prompt}</Text>

        <View style={{ gap: 10 }}>
          {(current?.options || []).map((opt) => {
            const on = selected === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                activeOpacity={0.85}
                disabled={phase === 'submitting'}
                onPress={() =>
                  current &&
                  setAnswers((prev) => ({ ...prev, [String(current._id || '')]: opt.key }))
                }
                style={[styles.option, on ? styles.optionOn : null]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.optKey, on ? styles.optKeyOn : null]}>
                  <Text style={[styles.optKeyText, on ? { color: '#fff' } : null]}>{opt.key}</Text>
                </View>
                <Text style={[styles.optText, on ? { color: '#fff', fontWeight: '700' } : null]}>
                  {opt.text}
                </Text>
                {on ? <Ionicons name="checkmark-circle" size={20} color={C.green} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.navRow}>
          <TouchableOpacity
            onPress={goPrevious}
            disabled={index === 0 || phase === 'submitting'}
            style={[styles.navBtn, index === 0 ? styles.navBtnDisabled : null]}
            accessibilityRole="button"
            accessibilityLabel="Previous question"
          >
            <Ionicons name="chevron-back" size={18} color="#fff" />
            <Text style={styles.navBtnText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={goForward}
            disabled={phase === 'submitting'}
            style={styles.navBtn}
            accessibilityRole="button"
            accessibilityLabel="Skip question"
          >
            <Text style={styles.navBtnText}>Skip</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={goForward}
            disabled={!selected || phase === 'submitting'}
            style={[styles.navNext, !selected ? styles.navBtnDisabled : null]}
            accessibilityRole="button"
            accessibilityLabel={isLast ? 'Review answers' : 'Next question'}
          >
            <Text style={styles.navNextText}>{isLast ? 'Review' : 'Next'}</Text>
            <Ionicons name="chevron-forward" size={18} color="#042F2E" />
          </TouchableOpacity>
        </View>
      </ScrollView>

      <View style={[styles.bannerWrap, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <QuizBannerAds />
      </View>
      <QuizImageZoomModal visible={!!zoomUri} uri={zoomUri} onClose={() => setZoomUri('')} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: C.headerBottom,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  topSub: { color: '#CFE9DD', fontSize: 12, marginTop: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 10 },
  muted: { color: C.muted, fontSize: 13 },
  msgCard: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 8,
    padding: 24,
    borderRadius: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  msgTitle: { color: '#fff', fontWeight: '800', fontSize: 20, textAlign: 'center' },
  msgBody: { color: C.muted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  score: { color: '#fff', fontWeight: '900', fontSize: 52 },
  scoreOf: { color: C.muted, fontSize: 24, fontWeight: '700' },
  primary: {
    alignSelf: 'stretch',
    marginTop: 14,
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: C.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#042F2E', fontWeight: '800', fontSize: 15 },
  progressCard: {
    borderRadius: 18,
    padding: 14,
    gap: 10,
    backgroundColor: 'rgba(34,226,122,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(34,226,122,0.25)',
  },
  progressTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressTitle: { color: '#fff', fontWeight: '800', fontSize: 14, flex: 1 },
  captureNote: { color: '#CFE9DD', fontSize: 11, fontWeight: '600' },
  progressMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reviewLink: { color: C.green, fontSize: 12, fontWeight: '800' },
  reviewSummary: { color: '#fff', fontSize: 14, fontWeight: '700' },
  reviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  reviewCell: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  reviewCellOn: { backgroundColor: 'rgba(34,226,122,0.2)', borderColor: C.green },
  reviewCellOff: { backgroundColor: 'rgba(245,200,75,0.12)', borderColor: 'rgba(245,200,75,0.55)' },
  reviewCellCurrent: { borderWidth: 2, borderColor: '#fff' },
  reviewCellText: { color: '#F5C84B', fontWeight: '800', fontSize: 15 },
  reviewCellTextOn: { color: '#fff' },
  legendRow: { flexDirection: 'row', gap: 16 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 12, height: 12, borderRadius: 4, borderWidth: 1 },
  legendText: { color: C.muted, fontSize: 12, fontWeight: '600' },
  navRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: C.hairline,
  },
  navBtnDisabled: { opacity: 0.4 },
  navBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  navNext: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: C.green,
  },
  navNextText: { color: '#042F2E', fontWeight: '800', fontSize: 15 },
  timerPill: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  timerText: { color: C.green, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  fill: { height: '100%', borderRadius: 4 },
  image: { width: '100%', borderRadius: 18 },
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
  prompt: { color: '#fff', fontSize: 20, fontWeight: '800', lineHeight: 27 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: C.hairline,
  },
  optionOn: { backgroundColor: 'rgba(34,226,122,0.16)', borderColor: C.green },
  optKey: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  optKeyOn: { backgroundColor: '#16A34A' },
  optKeyText: { color: '#E2E8F0', fontWeight: '800' },
  optText: { flex: 1, color: '#E2E8F0', fontSize: 15 },
  nextBtn: {
    minHeight: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  nextText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  bannerWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: C.bgDeep,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.hairline,
  },
});
