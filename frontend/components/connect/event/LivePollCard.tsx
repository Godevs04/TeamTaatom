import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  closeLivePoll,
  getCurrentPoll,
  voteLivePoll,
  type LivePoll,
  type LivePollState,
} from '../../../services/community';
import { EVENT_ACCENT } from './eventUi';
import LivePollComposerModal from './LivePollComposerModal';

type Props = {
  eventId: string;
  eventTitle?: string;
  isDark: boolean;
  ink: string;
  muted: string;
};

const POLL_LIVE_MS = 4000;
const POLL_IDLE_MS = 10000;

function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Applies a vote locally so the bars move the instant someone taps. */
function withVote(poll: LivePoll, key: string): LivePoll {
  if (poll.myVote === key) return poll;
  const had = poll.myVote != null;
  const total = poll.totalVotes + (had ? 0 : 1);
  const options = poll.options.map((o) => {
    let votes = o.votes;
    if (o.key === poll.myVote) votes -= 1;
    if (o.key === key) votes += 1;
    return { ...o, votes, percent: total ? Math.round((votes / total) * 100) : 0 };
  });
  return { ...poll, options, totalVotes: total, myVote: key };
}

function PulseDot({ color }: { color: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: 14,
          height: 14,
          borderRadius: 7,
          backgroundColor: color,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.6] }) }],
        }}
      />
      <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: color }} />
    </View>
  );
}

function OptionRow({
  option,
  selected,
  winner,
  closed,
  disabled,
  onPress,
  isDark,
  ink,
  muted,
}: {
  option: LivePoll['options'][number];
  selected: boolean;
  winner: boolean;
  closed: boolean;
  disabled: boolean;
  onPress: () => void;
  isDark: boolean;
  ink: string;
  muted: string;
}) {
  const fill = useRef(new Animated.Value(option.percent)).current;
  useEffect(() => {
    Animated.timing(fill, { toValue: option.percent, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [option.percent, fill]);

  const accent = winner ? EVENT_ACCENT.gold : EVENT_ACCENT.green;
  const track = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)';
  const bar = winner
    ? 'rgba(251,191,36,0.20)'
    : selected
      ? 'rgba(80,200,120,0.30)'
      : isDark
        ? 'rgba(255,255,255,0.09)'
        : 'rgba(15,23,42,0.08)';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Vote ${option.text}`}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor: track,
          borderColor: selected || winner ? accent : 'transparent',
          opacity: pressed && !disabled ? 0.9 : 1,
        },
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.optionBar,
          { backgroundColor: bar, width: fill.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) },
        ]}
      />
      <View style={styles.optionInner}>
        {option.imageUrl ? (
          <Image source={{ uri: option.imageUrl }} style={styles.optionImage} resizeMode="cover" />
        ) : (
          <View style={[styles.keyChip, { backgroundColor: selected ? accent : isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)' }]}>
            <Text style={[styles.keyText, { color: selected ? '#052E16' : ink }]}>{option.key}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.optionText, { color: ink }]} numberOfLines={2}>
            {option.text}
          </Text>
          {selected && !closed ? (
            <Text style={[styles.yourVote, { color: EVENT_ACCENT.green }]}>Your vote</Text>
          ) : null}
        </View>
        {winner ? <Ionicons name="trophy" size={16} color={EVENT_ACCENT.gold} style={{ marginRight: 6 }} /> : null}
        {selected && !winner ? (
          <Ionicons name="checkmark-circle" size={18} color={EVENT_ACCENT.green} style={{ marginRight: 6 }} />
        ) : null}
        <View style={{ alignItems: 'flex-end', minWidth: 44 }}>
          <Text style={[styles.percent, { color: ink }]}>{option.percent}%</Text>
          <Text style={[styles.votes, { color: muted }]}>{option.votes}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Live poll on the event screen: host asks one question, members vote, bars move live.
 * Self-contained — fetches, polls while on screen, and shows host controls when allowed.
 */
export default function LivePollCard({ eventId, eventTitle, isDark, ink, muted }: Props) {
  const [state, setState] = useState<LivePollState | null>(null);
  const [composer, setComposer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);
  const mounted = useRef(true);
  const voting = useRef(false);

  const refresh = useCallback(async () => {
    if (voting.current) return; // don't fight an in-flight vote
    try {
      const next = await getCurrentPoll(eventId);
      if (!mounted.current) return;
      if (next.poll?.serverNow) skew.current = new Date(next.poll.serverNow).getTime() - Date.now();
      setState(next);
    } catch {
      /* keep the last good state */
    }
  }, [eventId]);

  useEffect(() => {
    mounted.current = true;
    setState(null);
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [eventId, refresh]);

  const liveNow = state?.poll?.status === 'live';
  const everyMs = liveNow ? POLL_LIVE_MS : state?.eventLive ? POLL_IDLE_MS : 0;
  useEffect(() => {
    if (!everyMs) return undefined;
    const t = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [everyMs, refresh]);

  // Countdown tick (only while a timed poll is live).
  const closesAtMs = state?.poll?.closesAt ? new Date(state.poll.closesAt).getTime() : null;
  useEffect(() => {
    if (!liveNow || closesAtMs == null) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [liveNow, closesAtMs]);

  const vote = async (key: string) => {
    const poll = state?.poll;
    if (!poll || poll.status !== 'live' || !state?.canVote || voting.current) return;
    if (poll.myVote === key) return;
    voting.current = true;
    const before = state;
    setState({ ...state, poll: withVote(poll, key) });
    try {
      const res = await voteLivePoll(eventId, poll._id, key);
      if (mounted.current) setState((s) => (s ? { ...s, poll: res.poll } : s));
    } catch (e: any) {
      if (mounted.current) setState(before);
      Alert.alert('Could not save your vote', e?.userMessage || e?.message || 'Try again in a moment.');
    } finally {
      voting.current = false;
      void refresh();
    }
  };

  const endPoll = () => {
    const poll = state?.poll;
    if (!poll) return;
    Alert.alert('End this poll?', 'Voting stops and the result is posted to the event chats.', [
      { text: 'Keep open', style: 'cancel' },
      {
        text: 'End poll',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            const res = await closeLivePoll(eventId, poll._id);
            setState((s) => (s ? { ...s, poll: res.poll } : s));
          } catch (e: any) {
            Alert.alert('Could not end the poll', e?.userMessage || e?.message || 'Try again in a moment.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const poll = state?.poll || null;
  const showResult = useMemo(() => {
    if (!poll || poll.status !== 'closed') return false;
    if (state?.eventLive) return true;
    const closed = poll.closedAt ? new Date(poll.closedAt).getTime() : 0;
    return Date.now() - closed < 12 * 3600 * 1000;
  }, [poll, state?.eventLive]);

  if (!state) return null;

  const hairline = isDark ? 'rgba(80,200,120,0.22)' : 'rgba(80,200,120,0.3)';
  const surface = isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF';

  // Host, nothing running yet: a quiet invitation.
  if ((!poll || (poll.status === 'closed' && !showResult)) && state.canHost && state.eventLive) {
    return (
      <>
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={() => setComposer(true)}
          style={[styles.invite, { borderColor: hairline, backgroundColor: surface }]}
          accessibilityRole="button"
          accessibilityLabel="Start a live poll"
        >
          <View style={styles.inviteIcon}>
            <Ionicons name="stats-chart" size={18} color={EVENT_ACCENT.green} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inviteTitle, { color: ink }]}>Start a live poll</Text>
            <Text style={[styles.inviteSub, { color: muted }]}>Ask one question — votes update live.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={muted} />
        </TouchableOpacity>
        <LivePollComposerModal
          visible={composer}
          eventId={eventId}
          eventTitle={eventTitle}
          onClose={() => setComposer(false)}
          onLaunched={(p) => setState((s) => (s ? { ...s, poll: p } : s))}
        />
      </>
    );
  }

  if (!poll || (poll.status === 'closed' && !showResult)) return null;

  const closed = poll.status === 'closed';
  const remaining = closesAtMs != null ? closesAtMs - (now + skew.current) : null;
  const canVoteNow = !closed && state.canVote;

  return (
    <>
      <View style={[styles.card, { borderColor: hairline, backgroundColor: surface }]}>
        <View style={styles.head}>
          {closed ? (
            <View style={[styles.pill, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)' }]}>
              <Text style={[styles.pillText, { color: muted }]}>FINAL RESULT</Text>
            </View>
          ) : (
            <View style={[styles.pill, { backgroundColor: 'rgba(80,200,120,0.14)' }]}>
              <PulseDot color={EVENT_ACCENT.green} />
              <Text style={[styles.pillText, { color: EVENT_ACCENT.green }]}>LIVE POLL</Text>
            </View>
          )}
          <View style={{ flex: 1 }} />
          {!closed && remaining != null ? (
            <View style={styles.clock}>
              <Ionicons name="time-outline" size={13} color={muted} />
              <Text style={[styles.clockText, { color: remaining < 15000 ? '#EF4444' : muted }]}>
                {fmtClock(remaining)}
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={[styles.question, { color: ink }]}>{poll.question}</Text>

        <View style={{ gap: 8 }}>
          {poll.options.map((o) => (
            <OptionRow
              key={o.key}
              option={o}
              selected={poll.myVote === o.key}
              winner={closed && poll.winnerKeys.includes(o.key)}
              closed={closed}
              disabled={!canVoteNow || busy}
              onPress={() => void vote(o.key)}
              isDark={isDark}
              ink={ink}
              muted={muted}
            />
          ))}
        </View>

        <View style={styles.foot}>
          <Text style={[styles.footText, { color: muted }]}>
            {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
            {closed
              ? poll.closeReason === 'timer'
                ? ' · time is up'
                : poll.closeReason === 'event_ended'
                  ? ' · event ended'
                  : ' · poll ended'
              : canVoteNow
                ? poll.myVote
                  ? ' · you can change your vote'
                  : ' · tap an option to vote'
                : state.canVote
                  ? ''
                  : ' · join the community to vote'}
          </Text>
          {state.canHost ? (
            closed ? (
              state.eventLive ? (
                <TouchableOpacity onPress={() => setComposer(true)} hitSlop={8} accessibilityRole="button">
                  <Text style={[styles.hostLink, { color: EVENT_ACCENT.green }]}>New poll</Text>
                </TouchableOpacity>
              ) : null
            ) : (
              <TouchableOpacity onPress={endPoll} disabled={busy} hitSlop={8} accessibilityRole="button">
                {busy ? (
                  <ActivityIndicator size="small" color="#EF4444" />
                ) : (
                  <Text style={[styles.hostLink, { color: '#EF4444' }]}>End poll</Text>
                )}
              </TouchableOpacity>
            )
          ) : null}
        </View>
      </View>
      <LivePollComposerModal
        visible={composer}
        eventId={eventId}
        eventTitle={eventTitle}
        onClose={() => setComposer(false)}
        onLaunched={(p) => setState((s) => (s ? { ...s, poll: p } : s))}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, borderWidth: 1, padding: 16, marginBottom: 14, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1 },
  clock: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  clockText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  question: { fontSize: 18, fontWeight: '800', lineHeight: 24, letterSpacing: -0.2 },
  option: { borderRadius: 16, borderWidth: 1.5, overflow: 'hidden', minHeight: 56, justifyContent: 'center' },
  optionBar: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  optionInner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  optionImage: { width: 44, height: 44, borderRadius: 12 },
  keyChip: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  keyText: { fontSize: 13, fontWeight: '800' },
  optionText: { fontSize: 15, fontWeight: '600' },
  yourVote: { fontSize: 11, fontWeight: '700', marginTop: 1 },
  percent: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  votes: { fontSize: 11, fontVariant: ['tabular-nums'] },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  footText: { flex: 1, fontSize: 12 },
  hostLink: { fontSize: 13, fontWeight: '800' },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, borderWidth: 1, padding: 14, marginBottom: 14 },
  inviteIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(80,200,120,0.14)' },
  inviteTitle: { fontSize: 15, fontWeight: '800' },
  inviteSub: { fontSize: 12.5, marginTop: 1 },
});
