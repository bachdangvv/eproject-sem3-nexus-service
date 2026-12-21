/**
 * Shared types, section metadata, and error helpers for the Technical Portal.
 */
import { ApiError } from '../../types/nexus';

export type TechnicalSection =
  | 'assessments'
  | 'connections'
  | 'equipment'
  | 'lifecycle'
  | 'plan-changes';

export interface TechnicalSectionMeta {
  title: string;
  tokenLabel: string;
  subtitle: string;
  countLabel: string;
}

export const TECHNICAL_SECTION_META: Record<TechnicalSection, TechnicalSectionMeta> = {
  assessments: {
    title: 'Field Work Queue',
    tokenLabel: 'Work Queue',
    subtitle: '',
    countLabel: 'tasks',
  },
  connections: {
    title: 'Field Work Queue',
    tokenLabel: 'Work Queue',
    subtitle: '',
    countLabel: 'tasks',
  },
  equipment: {
    title: 'Equipment & Incidents',
    tokenLabel: 'Equipment',
    subtitle: '',
    countLabel: 'SKUs',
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

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
