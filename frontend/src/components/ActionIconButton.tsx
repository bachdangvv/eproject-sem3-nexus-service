import type { JSX, MouseEventHandler } from 'react';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { ButtonVariant } from '@astryxdesign/core/Button';

export type ActionIconName =
  | 'view'
  | 'edit'
  | 'delete'
  | 'archive'
  | 'deactivate'
  | 'reactivate'
  | 'reports'
  | 'receipt'
  | 'feedback'
  | 'rate'
  | 'pay'
  | 'createBill'
  | 'reverse'
  | 'refund'
  | 'reconcile'
  | 'approve'
  | 'confirm'
  | 'receive'
  | 'reject'
  | 'cancel'
  | 'survey'
  | 'install'
  | 'review'
  | 'activate'
  | 'powerOn'
  | 'suspend'
  | 'terminate'
  | 'replace'
  | 'download'
  | 'answer'
  | 'timeline';

const ACTION_ICON_MAP: Record<ActionIconName, `nexus:${string}`> = {
  view: 'nexus:action-view',
  edit: 'nexus:action-edit',
  delete: 'nexus:action-delete',
  archive: 'nexus:action-archive',
  deactivate: 'nexus:action-deactivate',
  reactivate: 'nexus:action-reactivate',
  reports: 'nexus:action-reports',
  receipt: 'nexus:action-receipt',
  feedback: 'nexus:action-feedback',
  rate: 'nexus:action-rate',
  pay: 'nexus:action-pay',
  createBill: 'nexus:action-create-bill',
  reverse: 'nexus:action-reverse',
  refund: 'nexus:action-reverse',
  reconcile: 'nexus:action-reconcile',
  approve: 'nexus:action-approve',
  confirm: 'nexus:action-approve',
  receive: 'nexus:action-receive',
  reject: 'nexus:action-reject',
  cancel: 'nexus:action-reject',
  survey: 'nexus:action-survey',
  install: 'nexus:action-install',
  review: 'nexus:action-review',
  activate: 'nexus:action-activate',
  powerOn: 'nexus:action-power-on',
  suspend: 'nexus:action-suspend',
  terminate: 'nexus:action-terminate',
  replace: 'nexus:action-replace',
  download: 'nexus:action-download',
  answer: 'nexus:action-answer',
  timeline: 'nexus:action-timeline',
};

export interface ActionIconButtonProps {
  action: ActionIconName;
  label: string;
  tooltip?: string;
  variant?: ButtonVariant;
  isDisabled?: boolean;
  isLoading?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
}

/** Compact icon-only action button for table action cells with accessible label and hover tooltip. */
export function ActionIconButton({
  action,
  label,
  tooltip,
  variant = 'secondary',
  isDisabled,
  isLoading,
  onClick,
}: ActionIconButtonProps): JSX.Element {
  return (
    <IconButton
      size="sm"
      variant={variant}
      label={label}
      tooltip={tooltip ?? label}
      icon={<Icon icon={ACTION_ICON_MAP[action]} size="sm" />}
      isDisabled={isDisabled}
      isLoading={isLoading}
      onClick={onClick}
    />
  );
}
