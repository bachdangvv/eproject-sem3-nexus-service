/**
 * Role-scoped notification bell trigger and popover shell for authenticated Nexus portals.
 * Filters incoming items strictly by the active user role and presents a clean empty state
 * until live workflow notifications are wired in.
 */
import { useMemo, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Popover } from '@astryxdesign/core/Popover';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Section } from '@astryxdesign/core/Section';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { Token, type TokenColor } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type { UserRole } from '../types/nexus';

export interface RoleNotificationItem {
  id: string;
  role: UserRole;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
  route?: string | null;
  orderCode?: string | null;
}

export interface RoleNotificationBellProps {
  role: UserRole;
  items?: readonly RoleNotificationItem[];
  unreadCount?: number;
  onSelectItem?: (item: RoleNotificationItem) => void;
  onMarkAllRead?: () => void;
}

const EMPTY_ITEMS: readonly RoleNotificationItem[] = [];

const ROLE_NOTIFICATION_META: Record<
  UserRole,
  { tokenLabel: string; tokenColor: TokenColor; emptyDescription: string }
> = {
  Admin: {
    tokenLabel: 'Admin',
    tokenColor: 'purple',
    emptyDescription: 'Workflow escalations and operational alerts for Admin will appear here.',
  },
  Retail: {
    tokenLabel: 'Retail',
    tokenColor: 'blue',
    emptyDescription:
      'Deposit rejections, approved extra charges, and order updates for Retail will appear here.',
  },
  Technical: {
    tokenLabel: 'Technical',
    tokenColor: 'blue',
    emptyDescription:
      'Field survey assignments, re-survey requests, and installation dispatches will appear here.',
  },
  TechLead: {
    tokenLabel: 'Tech Lead',
    tokenColor: 'purple',
    emptyDescription:
      'Submitted field surveys and installation handovers awaiting your review will appear here.',
  },
  Billing: {
    tokenLabel: 'Billing',
    tokenColor: 'blue',
    emptyDescription:
      'Stage 1 & Stage 2 payment confirmations and deposit refund tasks will appear here.',
  },
  Customer: {
    tokenLabel: 'Customer',
    tokenColor: 'blue',
    emptyDescription: 'Updates on your service orders, installations, and invoices will appear here.',
  },
};

function NotificationListContent({
  items,
  roleLabel,
  onSelect,
}: {
  items: readonly RoleNotificationItem[];
  roleLabel: string;
  onSelect: (item: RoleNotificationItem) => void;
}): JSX.Element {
  const list = (
    <List density="compact" hasDividers>
      {items.map((item) => (
        <ListItem
          key={item.id}
          align="first-line"
          label={item.title}
          startContent={
            <StatusDot
              variant={item.isRead ? 'neutral' : 'accent'}
              label={item.isRead ? 'Read notification' : 'Unread notification'}
            />
          }
          description={
            <VStack gap={1}>
              <Text type="supporting">{item.body}</Text>
              <HStack gap={2} vAlign="center" wrap="wrap">
                {item.orderCode && <Code>{item.orderCode}</Code>}
                <Timestamp value={item.createdAt} format="relative_short" />
              </HStack>
            </VStack>
          }
          onClick={() => onSelect(item)}
        />
      ))}
    </List>
  );

  if (items.length > 4) {
    return (
      <ScrollableArea axis="block" height={320} label={`${roleLabel} notifications list`}>
        {list}
      </ScrollableArea>
    );
  }

  return list;
}

/**
 * Persistent top-bar notification bell icon and role-scoped popover for the signed-in portal role.
 */
export function RoleNotificationBell({
  role,
  items = EMPTY_ITEMS,
  unreadCount,
  onSelectItem,
  onMarkAllRead,
}: RoleNotificationBellProps): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const meta = ROLE_NOTIFICATION_META[role];

  const roleItems = useMemo(
    () => items.filter((item) => item.role === role),
    [items, role],
  );
  const computedUnreadCount = useMemo(
    () => roleItems.filter((item) => !item.isRead).length,
    [roleItems],
  );
  const effectiveUnreadCount = unreadCount ?? computedUnreadCount;

  const buttonLabel =
    effectiveUnreadCount > 0
      ? `${meta.tokenLabel} notifications (${effectiveUnreadCount} unread)`
      : `${meta.tokenLabel} notifications`;

  const handleSelectItem = (item: RoleNotificationItem) => {
    onSelectItem?.(item);
    setIsOpen(false);
  };

  const popoverContent = (
    <VStack gap={0}>
      <Section variant="transparent" paddingInline={4} paddingBlock={3}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={2} vAlign="center">
            <Heading level={4}>Notifications</Heading>
            <Token size="sm" color={meta.tokenColor} label={meta.tokenLabel} />
          </HStack>
          {effectiveUnreadCount > 0 && onMarkAllRead ? (
            <Button size="sm" variant="ghost" label="Mark all read" onClick={onMarkAllRead} />
          ) : effectiveUnreadCount > 0 ? (
            <Badge variant="error" label={`${effectiveUnreadCount} unread`} />
          ) : (
            <Badge variant="neutral" label="0 unread" />
          )}
        </HStack>
      </Section>

      <Divider />

      {roleItems.length === 0 ? (
        <Section variant="transparent" padding={5}>
          <EmptyState
            isCompact
            headingLevel={5}
            icon={<Icon icon="nexus:bell" size="md" color="secondary" />}
            title="No notifications yet"
            description={meta.emptyDescription}
          />
        </Section>
      ) : (
        <NotificationListContent
          items={roleItems}
          roleLabel={meta.tokenLabel}
          onSelect={handleSelectItem}
        />
      )}
    </VStack>
  );

  return (
    <Popover
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      placement="below"
      alignment="end"
      width={360}
      padding={0}
      presentation="adaptive"
      label={`${meta.tokenLabel} notifications`}
      content={popoverContent}
    >
      <Button
        size="sm"
        variant="secondary"
        isIconOnly={effectiveUnreadCount === 0}
        label={buttonLabel}
        tooltip={isOpen ? undefined : buttonLabel}
        icon={<Icon icon={effectiveUnreadCount > 0 ? 'nexus:bell-unread' : 'nexus:bell'} size="sm" />}
      >
        {effectiveUnreadCount > 0 ? (
          <Badge variant="error" label={effectiveUnreadCount > 99 ? '99+' : effectiveUnreadCount} />
        ) : undefined}
      </Button>
    </Popover>
  );
}
