/**
 * Dismissable one-time Customer Portal credentials banner with copyable username and temporary password.
 */
import type { JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { CopyableId } from './StatusViews';

export interface IssuedPortalCredentials {
  customerCode: string;
  customerName?: string | null;
  username: string;
  temporaryPassword: string;
  mode?: 'created' | 'reset';
}

export function PortalCredentialsBanner({
  credentials,
  onDismiss,
}: {
  credentials: IssuedPortalCredentials | null;
  onDismiss: () => void;
}): JSX.Element | null {
  if (!credentials) {
    return null;
  }

  const customerSummary = credentials.customerName
    ? `${credentials.customerName} (${credentials.customerCode})`
    : credentials.customerCode;
  const isReset = credentials.mode === 'reset';

  return (
    <Banner
      key={`${credentials.customerCode}:${credentials.username}:${credentials.temporaryPassword}`}
      status="info"
      container="card"
      collapsible={false}
      isDismissable
      onDismiss={onDismiss}
      title={
        isReset
          ? `Temporary Password Reset — ${customerSummary}`
          : `Customer Login Created — ${customerSummary}`
      }
      description={
        isReset
          ? 'Share this new one-time temporary password with the subscriber now. The previous password is no longer valid and this password is shown only once.'
          : 'Share these one-time credentials with the subscriber now. The temporary password is shown only once and cannot be retrieved again.'
      }
    >
      <MetadataList columns={2}>
        <MetadataListItem label="Username">
          <CopyableId value={credentials.username} label="Username" />
        </MetadataListItem>
        <MetadataListItem label="Temporary Password (Shown Once)">
          <CopyableId value={credentials.temporaryPassword} label="Temporary Password" />
        </MetadataListItem>
      </MetadataList>
    </Banner>
  );
}
