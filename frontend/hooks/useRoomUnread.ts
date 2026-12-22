import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getRoomUnreadCounts } from '../services/community';
import { socketService } from '../services/socket';

/**
 * Unread message counts for a set of chat rooms, per signed-in user.
 * A room's count drops to 0 for this user once they open it (the chat screen marks messages seen),
 * and other members keep their own count. Refreshes on mount, when returning to this screen,
 * when the app comes to the foreground, on new socket messages, and every 30s as a fallback.
 */
export function useRoomUnread(chatIds: string[]) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const ids = Array.from(new Set(chatIds.filter(Boolean).map(String))).sort();
  const key = ids.join(',');
  const idsRef = useRef<string[]>(ids);
  idsRef.current = ids;
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstFocus = useRef(true);

  const refresh = useCallback(async () => {
    const list = idsRef.current;
    if (list.length === 0) {
      setCounts((c) => (Object.keys(c).length ? {} : c));
      return;
    }
    try {
      const res = await getRoomUnreadCounts(list);
      setCounts(res?.counts || {});
    } catch {
      /* keep last known counts */
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 30000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [key, refresh]);

  useEffect(() => {
    const onMessage = (payload: any) => {
      const chatId = String(payload?.chatId || '');
      if (!chatId || !idsRef.current.includes(chatId)) return;
      if (debounce.current) clearTimeout(debounce.current);
      debounce.current = setTimeout(() => void refresh(), 400);
    };
    void socketService.subscribe('message:new', onMessage);
    return () => {
      void socketService.unsubscribe('message:new', onMessage);
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [refresh]);

  // Coming back from the chat screen: the room was marked seen there, so the badge clears.
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void refresh();
    }, [refresh])
  );

  /** Optimistically clear a room's badge the moment the user opens it. */
  const clear = useCallback((chatId: string) => {
    setCounts((c) => (c[chatId] ? { ...c, [chatId]: 0 } : c));
  }, []);

  return { counts, clear, refresh };
}
