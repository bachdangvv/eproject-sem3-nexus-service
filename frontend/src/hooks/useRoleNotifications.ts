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

  useEffect(() => {
    onIncomingRef.current = onIncoming;
  }, [onIncoming]);

  const fetchFeed = useCallback(
    async (expectedScopeKey: string, expectedRole: UserRole) => {
      const feed = await getNotifications(MAX_FEED_ITEMS);
      const scopedItems = feed.items.filter((item) => item.role === expectedRole);
      for (const item of scopedItems) {
        seenIdsRef.current.add(item.id);
      }
      setState({
        scopeKey: expectedScopeKey,
        items: scopedItems,
        unreadCount: feed.unreadCount,
      });
    },
    [],
  );

  useEffect(() => {
    if (!scopeKey || !role) {
      seenIdsRef.current = new Set();
      return;
    }

    let active = true;
    let needsResync = false;
    seenIdsRef.current = new Set();

    const sync = () => {
      void fetchFeed(scopeKey, role).catch(() => {
        // Non-fatal: keep existing items if offline/reconnecting.
      });
    };

    sync();

    const closeStream = openNotificationStream({
      onNotification: (item) => {
        if (!active || item.role !== role) return;
        if (seenIdsRef.current.has(item.id)) return;
        seenIdsRef.current.add(item.id);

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
        if (active && needsResync) {
          needsResync = false;
          sync();
        }
      },
      onError: () => {
        needsResync = true;
      },
    });

    return () => {
      active = false;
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
