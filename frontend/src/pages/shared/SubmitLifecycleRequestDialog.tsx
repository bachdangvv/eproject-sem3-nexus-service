/**
 * Shared dialog allowing Retail and Technical staff to submit Suspend, Reactivate,
 * or Terminate requests for Tech Lead / Admin approval.
 */
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { TextArea } from '@astryxdesign/core/TextArea';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, ServiceTypeToken } from '../../components/StatusViews';
import { submitLifecycleRequest } from '../../services/operationsApi';
import {
  ApiError,
  type ConnectionLifecycleRequestView,
  type ConnectionLifecycleView,
  type LifecycleRequestAction,
  type ServiceTypeCode,
} from '../../types/nexus';

export interface SubmitLifecycleRequestDialogProps {
  connection: ConnectionLifecycleView | null;
  action: LifecycleRequestAction | null;
  onClose: () => void;
  onSubmitted: (created: ConnectionLifecycleRequestView) => void;
}

function extractError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function SubmitLifecycleRequestDialog({
  connection,
  action,
  onClose,
  onSubmitted,
}: SubmitLifecycleRequestDialogProps): JSX.Element {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMountedRef = useRef(true);
  const submittingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isOpen = Boolean(connection && action);
  const dialogKey = isOpen ? `${connection?.id ?? ''}::${action ?? ''}` : '';
  const [prevDialogKey, setPrevDialogKey] = useState(dialogKey);

  if (prevDialogKey !== dialogKey) {
    setPrevDialogKey(dialogKey);
    if (dialogKey) {
      setReason('');
      setError(null);
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!connection || !action || submittingRef.current || submitting) return;

    const trimmed = reason.trim();
    if (action === 'Suspend' && !trimmed) {
      setError('Enter a valid suspension reason.');
      return;
    }
    if (trimmed.length > 500) {
      setError('Reason must not exceed 500 characters.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const created = await submitLifecycleRequest({
        connectionId: connection.id,
        action,
        reason: trimmed || null,
      });
      if (!isMountedRef.current) return;
      toast({
        body: `${action} request #${created.id} submitted for ${connection.accountId}.`,
      });
      onSubmitted(created);
      onClose();
    } catch (err) {
      if (isMountedRef.current) {
        setError(extractError(err, `Failed to submit ${action.toLowerCase()} request.`));
      }
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const title = action && connection ? `Request ${action} · ${connection.accountId}` : 'Lifecycle Request';
  const subtitle =
    action === 'Suspend'
      ? 'Send a temporary suspension request to Tech Lead / Admin for approval.'
      : action === 'Reactivate'
        ? 'Send a service restoration request to Tech Lead / Admin for approval.'
        : 'Send a permanent termination request to Tech Lead / Admin for approval.';

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
      purpose="form"
      width={500}
    >
      <Layout
        header={
          <DialogHeader
            title={title}
            subtitle={subtitle}
            onOpenChange={(open) => {
              if (!open && !submitting) onClose();
            }}
          />
        }
        content={
          <LayoutContent>
            {connection && action && (
              <VStack gap={4}>
                <Banner
                  status={action === 'Terminate' ? 'error' : action === 'Suspend' ? 'warning' : 'info'}
                  container="card"
                  collapsible={false}
                  title={
                    action === 'Terminate'
                      ? 'Permanent Termination Review'
                      : action === 'Suspend'
                        ? 'Temporary Suspension Review'
                        : 'Service Reactivation Review'
                  }
                  description={
                    action === 'Terminate'
                      ? 'Once approved by Tech Lead or Admin, this line is permanently closed and deposit settlement is routed to Billing.'
                      : action === 'Suspend'
                        ? 'Service remains Active until Tech Lead or Admin approves this suspension request.'
                        : 'Service remains Suspended until Tech Lead or Admin approves reactivation.'
                  }
                />

                <Card padding={4} variant="muted">
                  <MetadataList columns={2}>
                    <MetadataListItem label="Account ID">
                      <Code>{connection.accountId}</Code>
                    </MetadataListItem>
                    <MetadataListItem label="Customer">
                      {connection.customerName}
                    </MetadataListItem>
                    <MetadataListItem label="Service Plan">
                      {connection.planName}
                    </MetadataListItem>
                    <MetadataListItem label="Service Type">
                      <ServiceTypeToken type={connection.type as ServiceTypeCode} />
                    </MetadataListItem>
                  </MetadataList>
                </Card>

                <ApiErrorBanner
                  title="Could not submit request"
                  error={error}
                  onDismiss={() => setError(null)}
                />

                <form id="submit-lifecycle-request-form" onSubmit={handleSubmit}>
                  <FormLayout>
                    <TextArea
                      label={action === 'Suspend' ? 'Suspension Reason' : 'Request Reason / Note'}
                      placeholder={
                        action === 'Suspend'
                          ? 'e.g. Overdue unpaid invoices, customer requested seasonal hold...'
                          : action === 'Reactivate'
                            ? 'e.g. Subscriber settled overdue balance or requested reconnection...'
                            : 'e.g. Subscriber relocating outside service coverage...'
                      }
                      value={reason}
                      onChange={setReason}
                      rows={3}
                      maxLength={500}
                      isRequired={action === 'Suspend'}
                      isOptional={action !== 'Suspend'}
                      width="100%"
                    />
                  </FormLayout>
                </form>
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end" gap={2}>
              <Button
                variant="ghost"
                label="Cancel"
                isDisabled={submitting}
                onClick={onClose}
              />
              <Button
                type="submit"
                form="submit-lifecycle-request-form"
                variant={action === 'Terminate' ? 'destructive' : 'primary'}
                label={action ? `Submit ${action} Request` : 'Submit Request'}
                isLoading={submitting}
                isDisabled={submitting || (action === 'Suspend' && !reason.trim())}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
