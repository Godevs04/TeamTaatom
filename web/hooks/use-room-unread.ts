"use client";

import * as React from "react";
import { getRoomUnreadCounts } from "../lib/community-api";
import { subscribeSocket, unsubscribeSocket } from "../lib/socket";

/**
 * Unread message counts for a set of chat rooms, per signed-in user. A room's count drops to 0 for
 * this user once they open it (the room page marks messages seen); other members keep their own.
 * Refreshes on mount, when the tab regains focus, on new socket messages, and every 30s.
 */
export function useRoomUnread(chatIds: string[]) {
  const [counts, setCounts] = React.useState<Record<string, number>>({});
  const ids = Array.from(new Set(chatIds.filter(Boolean).map(String))).sort();
  const key = ids.join(",");
  const idsRef = React.useRef<string[]>(ids);
  idsRef.current = ids;
  const debounce = React.useRef<number | null>(null);

  const refresh = React.useCallback(async () => {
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

  React.useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [key, refresh]);

  React.useEffect(() => {
    const onMessage = (payload: { chatId?: string }) => {
      const chatId = String(payload?.chatId || "");
      if (!chatId || !idsRef.current.includes(chatId)) return;
      if (debounce.current) window.clearTimeout(debounce.current);
      debounce.current = window.setTimeout(() => void refresh(), 400);
    };
    subscribeSocket("message:new", onMessage);
    return () => {
      unsubscribeSocket("message:new", onMessage);
      if (debounce.current) window.clearTimeout(debounce.current);
    };
  }, [refresh]);

  const clear = React.useCallback((chatId: string) => {
    setCounts((c) => (c[chatId] ? { ...c, [chatId]: 0 } : c));
  }, []);

  return { counts, clear, refresh };
}
