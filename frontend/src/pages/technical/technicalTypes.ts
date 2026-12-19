/**
 * Shared types, section metadata, and Order ID validation helpers for the Technical Portal.
 */
import {
  ApiError,
  type OrderStatus,
  type OrderView,
  type ServiceTypeCode,
} from '../../types/nexus';

export type TechnicalSection =
  | 'assessments'
  | 'connections'
  | 'equipment'
  | 'orders'
  | 'lifecycle'
  | 'plan-changes';

export type OrderRow = OrderView & Record<string, unknown>;

export interface TechnicalSectionMeta {
  title: string;
  tokenLabel: string;
  subtitle: string;
  countLabel: string;
}

export const TECHNICAL_SECTION_META: Record<TechnicalSection, TechnicalSectionMeta> = {
  assessments: {
    title: 'Field Surveys',
    tokenLabel: 'Surveys',
    subtitle: '',
    countLabel: 'pending',
  },
  connections: {
    title: 'Installations',
    tokenLabel: 'Installations',
    subtitle: '',
    countLabel: 'ready',
  },
  equipment: {
    title: 'Equipment & Incidents',
    tokenLabel: 'Equipment',
    subtitle: '',
    countLabel: 'incidents',
  },
  orders: {
    title: 'All Orders',
    tokenLabel: 'Orders',
    subtitle: '',
    countLabel: 'orders',
  },
  lifecycle: {
    title: 'Connections',
    tokenLabel: 'Lifecycle',
    subtitle: '',
    countLabel: 'connections',
  },
  'plan-changes': {
    title: 'Plan Changes',
    tokenLabel: 'Plan Changes',
    subtitle: '',
    countLabel: 'requests',
  },
};

export interface TechnicalSectionProps {
  refreshTrigger: number;
  onCountChange: (count: number | null) => void;
  onRefreshingChange: (refreshing: boolean) => void;
  hidePricing?: boolean;
}

export type OrderStatusFilter = 'ALL' | OrderStatus;

export const ORDER_STATUS_FILTER_ITEMS: Array<{
  value: OrderStatusFilter;
  label: string;
}> = [
  { value: 'ALL', label: 'All' },
  { value: 'Pending', label: 'Pending Deposit' },
  { value: 'PendingInitialBilling', label: 'Stage 1 Confirm' },
  { value: 'SurveyPending', label: 'Survey Pending' },
  { value: 'SurveySubmitted', label: 'Survey Review' },
  { value: 'PendingFinalBilling', label: 'Stage 2 Confirm' },
  { value: 'ReadyForInstallation', label: 'Ready to Install' },
  { value: 'InstallationSubmitted', label: 'Activation Review' },
  { value: 'NotFeasible', label: 'Not Feasible' },
  { value: 'Connected', label: 'Connected' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export const ORDER_CODE_REGEX = /^[DBT][0-9]{10}$/i;
export const MAX_ASSESSMENT_NOTE_LENGTH = 500;

export const SERVICE_TYPE_LABELS: Record<ServiceTypeCode, string> = {
  D: 'Dial-Up (D)',
  B: 'Broadband (B)',
  T: 'Landline (T)',
};

export function isValidOrderCode(raw: string): boolean {
  const upper = raw.trim().toUpperCase();
  if (!ORDER_CODE_REGEX.test(upper)) {
    return false;
  }
  const serial = Number(upper.slice(1));
  return Number.isInteger(serial) && serial >= 1;
}

export function requiresLandlineCheck(order: OrderView): boolean {
  return order.request.type === 'D' && !order.request.hasNexusLandline;
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function extractFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || !err.errors) {
    return {};
  }
  const mapped: Record<string, string> = {};
  for (const [key, messages] of Object.entries(err.errors)) {
    if (Array.isArray(messages) && messages.length > 0 && messages[0]) {
      mapped[key.toLowerCase()] = messages[0];
    }
  }
  return mapped;
}
