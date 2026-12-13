/**
 * Notification REST and Server-Sent Events (SSE) client helpers for role-scoped notifications.
 */
import type { RoleNotificationItem } from '../components/RoleNotificationBell';
import type { UserRole } from '../types/nexus';
import { apiRequest } from './apiClient';

interface NotificationItemDto {
  id: number | string;
  role: UserRole;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
  route?: string | null;
  orderCode?: string | null;
}

interface NotificationFeedDto {
  items: NotificationItemDto[];
  unreadCount: number;
}

function normalizeNotification(dto: NotificationItemDto): RoleNotificationItem {
  return {
    id: String(dto.id),
    role: dto.role,
    title: dto.title,
    body: dto.body,
    createdAt: dto.createdAt,
    isRead: Boolean(dto.isRead),
    route: dto.route ?? null,
    orderCode: dto.orderCode ?? null,
  };
}

export async function getNotifications(
  limit = 50,
  signal?: AbortSignal,
): Promise<{ items: RoleNotificationItem[]; unreadCount: number }> {
  const feed = await apiRequest<NotificationFeedDto>(`/notifications?limit=${limit}`, { signal });
  return {
    items: (feed.items ?? []).map(normalizeNotification),
    unreadCount: typeof feed.unreadCount === 'number' ? feed.unreadCount : 0,
  };
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiRequest<void>(`/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

export async function markAllNotificationsRead(): Promise<{ markedCount: number }> {
  return apiRequest<{ markedCount: number }>('/notifications/read-all', {
    method: 'POST',
  });
}

export interface NotificationStreamHandlers {
  onNotification: (item: RoleNotificationItem) => void;
  onOpen?: () => void;
  onError?: () => void;
}

export function openNotificationStream({
  onNotification,
  onOpen,
  onError,
}: NotificationStreamHandlers): () => void {
  if (typeof EventSource === 'undefined') {
    return () => {};
  }

  const source = new EventSource('/api/notifications/stream', {
    withCredentials: true,
  });

  const handleNotification = (event: MessageEvent<string>) => {
    try {
      const dto = JSON.parse(event.data) as NotificationItemDto;
      if (!dto || dto.id == null || !dto.role || !dto.title) return;
      onNotification(normalizeNotification(dto));
    } catch {
      // Ignore malformed SSE frames.
    }
  };

  const handleOpen = () => {
    onOpen?.();
  };

  const handleError = () => {
    onError?.();
  };

  source.addEventListener('notification', handleNotification as EventListener);
  source.addEventListener('open', handleOpen);
  source.addEventListener('error', handleError);

  return () => {
    source.removeEventListener('notification', handleNotification as EventListener);
    source.removeEventListener('open', handleOpen);
    source.removeEventListener('error', handleError);
    source.close();
  };
}
