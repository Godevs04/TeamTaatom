import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Modal, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { FullWindowOverlay } from 'react-native-screens';
import { useTheme } from '../context/ThemeContext';
import {
  getCurrentDialog,
  resolveDialog,
  setDialogHostMounted,
  subscribeDialogs,
  type DialogButton,
  type DialogConfig,
} from '../utils/dialogStore';

type Tone = 'info' | 'success' | 'warning' | 'error';

const ERROR_RE = /\b(error|failed|failure|could ?n[’']?t|can[’']?t|cannot|unable|invalid|denied|not allowed|something went wrong)\b/i;
const SUCCESS_RE = /\b(success|saved|done|sent|released|updated|created|published|thank|welcome|all set|submitted)\b/i;

/** The icon follows what the dialog is about — no per-call-site tagging needed. */
function toneFor(cfg: DialogConfig): Tone {
  if (cfg.buttons.some((b) => b.style === 'destructive')) return 'warning';
  const text = `${cfg.title} ${cfg.message || ''}`;
  if (ERROR_RE.test(text)) return 'error';
  if (cfg.buttons.length <= 1 && SUCCESS_RE.test(text)) return 'success';
  return 'info';
}

const TONES: Record<Tone, { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  info: { icon: 'information', color: '#1C73B4' },
  success: { icon: 'checkmark', color: '#0F9D6E' },
  warning: { icon: 'alert', color: '#B45309' },
  error: { icon: 'close', color: '#C2413A' },
};

function useCurrentDialog(): DialogConfig | null {
  const [cfg, setCfg] = useState<DialogConfig | null>(getCurrentDialog());
  useEffect(() => {
    setDialogHostMounted(true);
    const sync = () => setCfg(getCurrentDialog());
    const off = subscribeDialogs(sync);
    sync();
    return () => {
      off();
      setDialogHostMounted(false);
    };
  }, []);
  return cfg;
}

export default function AppDialogHost() {
  const cfg = useCurrentDialog();
  const { theme, isDark } = useTheme();
  const scale = useRef(new Animated.Value(0.96)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const busy = useRef(false);
  const id = cfg?.id;

  useEffect(() => {
    if (id == null) return;
    busy.current = false;
    scale.setValue(0.96);
    fade.setValue(0);
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, tension: 78, friction: 11 }),
      Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }),
    ]).start();
  }, [id, scale, fade]);

  const buttons = useMemo(() => {
    const list = cfg?.buttons || [];
    const cancel = list.filter((b) => b.style === 'cancel');
    const actions = list.filter((b) => b.style !== 'cancel');
    return { cancel, actions };
  }, [cfg]);

  const press = (b?: DialogButton) => {
    if (!cfg || busy.current) return;
    busy.current = true;
    resolveDialog(cfg.id);
    try {
      void b?.onPress?.();
    } catch {
      /* a handler error must never leave the dialog stuck */
    }
  };

  const dismiss = () => {
    if (!cfg?.cancelable) return;
    const cancel = buttons.cancel[0];
    if (!busy.current) {
      busy.current = true;
      resolveDialog(cfg.id);
      try {
        void cancel?.onPress?.();
        cfg.onDismiss?.();
      } catch {
        /* ignore */
      }
    }
  };

  // Android: hardware back closes only cancelable dialogs.
  useEffect(() => {
    if (!cfg || Platform.OS !== 'android') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  if (!cfg) return null;

  const tone = TONES[toneFor(cfg)];
  const parts = (cfg.message || '')
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hairline = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
  const ghostBg = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)';

  // Last action is the primary (filled); other actions are outlined; cancel is always outlined.
  const primary = buttons.actions[buttons.actions.length - 1];
  const secondary = [...buttons.cancel, ...buttons.actions.slice(0, -1)];
  const stacked = cfg.buttons.length > 2;

  const renderButton = (b: DialogButton, kind: 'primary' | 'ghost', key: string) => {
    const danger = b.style === 'destructive';
    if (kind === 'primary') {
      return (
        <TouchableOpacity
          key={key}
          style={styles.btnWrap}
          onPress={() => press(b)}
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel={b.text}
        >
          {danger ? (
            <View style={[styles.btnFill, { backgroundColor: '#C2413A' }]}>
              <Text style={styles.btnFillText}>{b.text}</Text>
            </View>
          ) : (
            <LinearGradient
              colors={['#1C73B4', '#38BDF8']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.btnFill}
            >
              <Text style={styles.btnFillText}>{b.text}</Text>
            </LinearGradient>
          )}
        </TouchableOpacity>
      );
    }
    return (
      <TouchableOpacity
        key={key}
        style={[styles.btnWrap, styles.btnGhost, { borderColor: hairline, backgroundColor: ghostBg }]}
        onPress={() => press(b)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={b.text}
      >
        <Text style={[styles.btnGhostText, { color: danger ? '#C2413A' : theme.colors.text }]}>{b.text}</Text>
      </TouchableOpacity>
    );
  };

  const body = (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessible={false}>
        <BlurView intensity={isDark ? 42 : 28} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? 'rgba(6,12,22,0.46)' : 'rgba(15,23,42,0.22)' },
          ]}
        />
      </Pressable>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.card,
          {
            backgroundColor: isDark ? 'rgba(10,18,32,0.96)' : 'rgba(255,255,255,0.97)',
            borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
            opacity: fade,
            transform: [{ scale }],
          },
        ]}
      >
        <View style={styles.content}>
          <View style={styles.iconRow}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: `${tone.color}1F`, borderColor: `${tone.color}47` },
              ]}
            >
              <Ionicons name={tone.icon} size={22} color={tone.color} />
            </View>
          </View>
          {cfg.title ? <Text style={[styles.title, { color: theme.colors.text }]}>{cfg.title}</Text> : null}
          {parts.map((p, i) => (
            <Text
              key={`${i}-${p.slice(0, 12)}`}
              style={[i === 0 ? styles.message : styles.hint, { color: theme.colors.textSecondary }]}
            >
              {p}
            </Text>
          ))}
          <View style={[styles.buttons, stacked ? styles.buttonsStacked : null]}>
            {stacked ? (
              <>
                {primary ? renderButton(primary, 'primary', 'primary') : null}
                {secondary.map((b, i) => renderButton(b, 'ghost', `g${i}`))}
              </>
            ) : (
              <>
                {secondary.map((b, i) => renderButton(b, 'ghost', `g${i}`))}
                {primary ? renderButton(primary, 'primary', 'primary') : null}
              </>
            )}
          </View>
        </View>
      </Animated.View>
    </View>
  );

  // iOS: a separate window above everything, so it also shows over other open Modals.
  if (Platform.OS === 'ios') return <FullWindowOverlay>{body}</FullWindowOverlay>;
  return (
    <Modal visible transparent animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      {body}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 28 },
  card: {
    width: '100%',
    maxWidth: 332,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.14,
    shadowRadius: 28,
    elevation: 10,
  },
  content: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 20 },
  iconRow: { alignItems: 'center', marginBottom: 16 },
  iconBadge: { width: 48, height: 48, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '600', textAlign: 'center', marginBottom: 8, letterSpacing: -0.4 },
  message: { fontSize: 14, textAlign: 'center', lineHeight: 21, marginBottom: 8 },
  hint: { fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 8 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  buttonsStacked: { flexDirection: 'column' },
  btnWrap: { flex: 1, minHeight: 50, borderRadius: 16, overflow: 'hidden' },
  btnFill: { flex: 1, minHeight: 50, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  btnFillText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600', letterSpacing: -0.1, textAlign: 'center' },
  btnGhost: { borderWidth: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  btnGhostText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
