import type { JSX, MouseEventHandler } from 'react';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { ButtonVariant } from '@astryxdesign/core/Button';
import {
  Archive,
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  Eye,
  FilePlus2,
  FileText,
  History,
  MessageSquarePlus,
  MessageSquareReply,
  PackageCheck,
  PauseCircle,
  Pencil,
  Power,
  PowerOff,
  ReceiptText,
  RotateCcw,
  Scale,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react';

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

function renderActionGlyph(action: ActionIconName): JSX.Element {
  const props = { size: 15, strokeWidth: 2, 'aria-hidden': true as const };
  switch (action) {
    case 'view':
      return <Eye {...props} />;
    case 'edit':
      return <Pencil {...props} />;
    case 'delete':
      return <Trash2 {...props} />;
    case 'archive':
      return <Archive {...props} />;
    case 'deactivate':
      return <Ban {...props} />;
    case 'reactivate':
      return <UserCheck {...props} />;
    case 'reports':
      return <FileText {...props} />;
    case 'receipt':
      return <ReceiptText {...props} />;
    case 'feedback':
      return <MessageSquarePlus {...props} />;
    case 'rate':
      return <Star {...props} />;
    case 'pay':
      return <CreditCard {...props} />;
    case 'createBill':
      return <FilePlus2 {...props} />;
    case 'reverse':
    case 'refund':
      return <RotateCcw {...props} />;
    case 'reconcile':
      return <Scale {...props} />;
    case 'approve':
    case 'confirm':
      return <CheckCircle2 {...props} />;
    case 'receive':
      return <PackageCheck {...props} />;
    case 'reject':
    case 'cancel':
      return <XCircle {...props} />;
    case 'survey':
      return <ClipboardCheck {...props} />;
    case 'install':
      return <Wrench {...props} />;
    case 'review':
      return <ShieldCheck {...props} />;
    case 'activate':
      return <Zap {...props} />;
    case 'powerOn':
      return <Power {...props} />;
    case 'suspend':
      return <PauseCircle {...props} />;
    case 'terminate':
      return <PowerOff {...props} />;
    case 'replace':
      return <ArrowLeftRight {...props} />;
    case 'download':
      return <Download {...props} />;
    case 'answer':
      return <MessageSquareReply {...props} />;
    case 'timeline':
      return <History {...props} />;
  }
}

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
      icon={renderActionGlyph(action)}
      isDisabled={isDisabled}
      isLoading={isLoading}
      onClick={onClick}
    />
  );
}
