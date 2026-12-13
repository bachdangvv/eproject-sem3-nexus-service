/**
 * React hook maintaining the signed-in role's notification feed, live SSE stream, and read receipts.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoleNotificationItem } from '../components/RoleNotificationBell';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  openNotificationStream,
} from '../services/notificationsApi';
import type { UserRole } from '../types/nexus';

interface ScopedFeedState {
  scopeKey: string | null;
  items: RoleNotificationItem[];
  unreadCount: number;
}

export interface UseRoleNotificationsOptions {
  role: UserRole | null;
  username: string | null;
  onIncoming?: (item: RoleNotificationItem) => void;
}

export interface UseRoleNotificationsResult {
  items: readonly RoleNotificationItem[];
  unreadCount: number;
  markRead: (item: RoleNotificationItem) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const MAX_FEED_ITEMS = 50;

export function useRoleNotifications({
  role,
  username,
  onIncoming,
}: UseRoleNotificationsOptions): UseRoleNotificationsResult {
  const scopeKey = role && username ? `${role}:${username}` : null;

  const [state, setState] = useState<ScopedFeedState>({
    scopeKey,
    items: [],
    unreadCount: 0,
  });

  const onIncomingRef = useRef(onIncoming);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const liveIdsRef = useRef<Set<string>>(new Set());
  const activeScopeRef = useRef<string | null>(scopeKey);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onIncomingRef.current = onIncoming;
  }, [onIncoming]);

  const fetchFeed = useCallback(
    async (expectedScopeKey: string, expectedRole: UserRole, mergeLive = false) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const seq = ++requestSeqRef.current;

      const feed = await getNotifications(MAX_FEED_ITEMS, controller.signal);
      if (
        controller.signal.aborted ||
        seq !== requestSeqRef.current ||
        activeScopeRef.current !== expectedScopeKey
      ) {
        return;
      }

      const scopedItems = feed.items.filter((item) => item.role === expectedRole);
      const fetchedIds = new Set(scopedItems.map((item) => item.id));
      for (const id of fetchedIds) {
        seenIdsRef.current.add(id);
        liveIdsRef.current.delete(id);
      }

      setState((prev) => {
        const extraLive =
          mergeLive && prev.scopeKey === expectedScopeKey
            ? prev.items.filter((item) => !fetchedIds.has(item.id) && liveIdsRef.current.has(item.id))
            : [];
        const extraUnread = extraLive.reduce((count, item) => count + (item.isRead ? 0 : 1), 0);
        return {
          scopeKey: expectedScopeKey,
          items: [...extraLive, ...scopedItems].slice(0, MAX_FEED_ITEMS),
          unreadCount: feed.unreadCount + extraUnread,
        };
      });
    },
    [],
  );

  useEffect(() => {
    activeScopeRef.current = scopeKey;
    requestSeqRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    seenIdsRef.current = new Set();
    liveIdsRef.current = new Set();

    if (!scopeKey || !role) {
      return;
    }

    let active = true;
    let hasOpenedOnce = false;
    let needsResync = false;

    const sync = (mergeLive: boolean) => {
      void fetchFeed(scopeKey, role, mergeLive).catch(() => {
        // Non-fatal: keep existing items if offline/reconnecting or aborted.
      });
    };

    sync(true);

    const closeStream = openNotificationStream({
      onNotification: (item) => {
        if (!active || activeScopeRef.current !== scopeKey || item.role !== role) return;
        if (seenIdsRef.current.has(item.id)) return;
        seenIdsRef.current.add(item.id);
        liveIdsRef.current.add(item.id);

        setState((prev) => {
          const baseItems = prev.scopeKey === scopeKey ? prev.items : [];
          const baseUnread = prev.scopeKey === scopeKey ? prev.unreadCount : 0;
          if (baseItems.some((existing) => existing.id === item.id)) {
            return prev;
          }
          return {
            scopeKey,
            items: [item, ...baseItems].slice(0, MAX_FEED_ITEMS),
            unreadCount: item.isRead ? baseUnread : baseUnread + 1,
          };
        });

        if (!item.isRead) {
          onIncomingRef.current?.(item);
        }
      },
      onOpen: () => {
        if (!active) return;
        if (!hasOpenedOnce || needsResync) {
          hasOpenedOnce = true;
          needsResync = false;
          sync(true);
        }
      },
      onError: () => {
        needsResync = true;
      },
    });

    return () => {
      active = false;
      requestSeqRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      closeStream();
    };
  }, [fetchFeed, role, scopeKey]);

  const activeItems = state.scopeKey === scopeKey ? state.items : [];
  const activeUnreadCount = state.scopeKey === scopeKey ? state.unreadCount : 0;

  const markRead = useCallback(
    async (item: RoleNotificationItem) => {
      if (!scopeKey || !role || item.isRead) return;

      setState((prev) => {
        if (prev.scopeKey !== scopeKey) return prev;
        let decremented = false;
        const nextItems = prev.items.map((existing) => {
          if (existing.id === item.id && !existing.isRead) {
            decremented = true;
            return { ...existing, isRead: true };
          }
          return existing;
        });
        return {
          scopeKey,
          items: nextItems,
          unreadCount: decremented ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
        };
      });

      try {
        await markNotificationRead(item.id);
      } catch {
        void fetchFeed(scopeKey, role).catch(() => {});
      }
    },
    [fetchFeed, role, scopeKey],
  );

  const markAllRead = useCallback(async () => {
    if (!scopeKey || !role) return;

    setState((prev) => {
      if (prev.scopeKey !== scopeKey) return prev;
      return {
        scopeKey,
        items: prev.items.map((existing) =>
          existing.isRead ? existing : { ...existing, isRead: true },
        ),
        unreadCount: 0,
      };
    });

    try {
      await markAllNotificationsRead();
    } catch {
      void fetchFeed(scopeKey, role).catch(() => {});
    }
  }, [fetchFeed, role, scopeKey]);

  return {
    items: activeItems,
    unreadCount: activeUnreadCount,
    markRead,
    markAllRead,
  };
}
