/* oxlint-disable react/only-export-components */
/**
 * Shared status pills, copyable identifiers, order detail drawer, and error/offline banners.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type {
  BillingStatus,
  BillingView,
  CustomerQueryStatus,
  CustomerStatus,
  FeedbackInput,
  OrderDetailView,
  OrderStatus,
  PlanChangeStatus,
  PublicServiceType,
  ServiceTypeCode,
} from '../types/nexus';

const SERVICE_TYPE_SHORT: Record<ServiceTypeCode, string> = {
  D: 'Dial-Up (D)',
  B: 'Broadband (B)',
  T: 'Landline (T)',
};

const SERVICE_TYPE_LABEL: Record<ServiceTypeCode, string> = {
  D: 'Dial-Up Connection',
  B: 'Broadband Connection',
  T: 'Landline Connection',
};

const PUBLIC_SERVICE_LABEL: Record<PublicServiceType, string> = {
  DIAL_UP: 'Dial-Up',
  BROADBAND: 'Broadband',
  LANDLINE: 'Landline',
};

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatUsd(value: number): string {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return USD_FORMATTER.format(rounded);
}

// Invoice paidAt marks full settlement; individual payments have their own timestamps.
export function lastPaymentAt(record: Pick<BillingView, 'paidAt' | 'payments'>): string | null {
  return (record.payments ?? []).reduce<string | null>((latest, payment) =>
    !latest || Date.parse(payment.paidAt) > Date.parse(latest) ? payment.paidAt : latest,
  record.paidAt);
}

export function CopyableId({
  value,
  label,
  wrap = false,
}: {
  value: string;
  label?: string;
  wrap?: boolean;
}) {
  const toast = useToast();
  const handleCopy = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    toast({ body: `Copied ${label || 'ID'}: ${value}` });
  };
  return (
    <HStack gap={1} vAlign="center" wrap={wrap ? 'wrap' : 'nowrap'}>
      <Code>{value}</Code>
      <Button
        size="sm"
        variant="ghost"
        isIconOnly
        label={`Copy ${label || value}`}
        icon={<Icon icon="copy" />}
        onClick={handleCopy}
      />
    </HStack>
  );
}

export function ServiceTypeToken({
  type,
}: {
  type: ServiceTypeCode | PublicServiceType;
}) {
  if (type === 'D' || type === 'DIAL_UP') {
    return (
      <Token
        size="sm"
        color="purple"
        label={type === 'D' ? SERVICE_TYPE_SHORT.D : PUBLIC_SERVICE_LABEL.DIAL_UP}
      />
    );
  }
  if (type === 'B' || type === 'BROADBAND') {
    return (
      <Token
        size="sm"
        color="blue"
        label={type === 'B' ? SERVICE_TYPE_SHORT.B : PUBLIC_SERVICE_LABEL.BROADBAND}
      />
    );
  }
  return (
    <Token
      size="sm"
      color="teal"
      label={type === 'T' ? SERVICE_TYPE_SHORT.T : PUBLIC_SERVICE_LABEL.LANDLINE}
    />
  );
}

export function StatusLabel({
  variant,
  label,
}: {
  variant: 'success' | 'warning' | 'error' | 'accent' | 'neutral';
  label: string;
}) {
  return (
    <HStack gap={1.5} vAlign="center" wrap="nowrap">
      <StatusDot variant={variant} label={label} />
      <Text type="body" textWrap="nowrap">
        {label}
      </Text>
    </HStack>
  );
}

export function formatOrderStatusLabel(status: OrderStatus | string): string {
  switch (status) {
    case 'Pending':
      return 'Pending Deposit';
    case 'PendingInitialBilling':
      return 'Stage 1 Confirm';
    case 'SurveyPending':
      return 'Survey Pending';
    case 'SurveySubmitted':
      return 'Survey Review';
    case 'PendingFinalBilling':
      return 'Stage 2 Confirm';
    case 'ReadyForInstallation':
      return 'Ready to Install';
    case 'InstallationSubmitted':
      return 'Activation Review';
    case 'Feasible':
      return 'Feasible';
    case 'NotFeasible':
      return 'Not Feasible';
    case 'Connected':
      return 'Connected';
    case 'Cancelled':
      return 'Cancelled';
    case 'Active':
      return 'Active';
    case 'ACTIVE':
      return 'ACTIVE';
    case 'TemporarilyInactive':
      return 'Suspended';
    case 'PermanentlyInactive':
      return 'Terminated';
    default:
      return status;
  }
}

function getOrderStatusVariant(
  status: OrderStatus | string,
): 'success' | 'warning' | 'error' | 'accent' | 'neutral' {
  switch (status) {
    case 'Pending':
    case 'PendingInitialBilling':
    case 'SurveySubmitted':
    case 'PendingFinalBilling':
    case 'InstallationSubmitted':
    case 'TemporarilyInactive':
      return 'warning';
    case 'SurveyPending':
    case 'ReadyForInstallation':
    case 'Feasible':
      return 'accent';
    case 'NotFeasible':
    case 'PermanentlyInactive':
      return 'error';
    case 'Connected':
    case 'Active':
    case 'ACTIVE':
      return 'success';
    default:
      return 'neutral';
  }
}

function resolveTimelineEventDisplay(
  status: OrderStatus | string,
  note?: string | null,
): {
  label: string;
  variant: 'success' | 'warning' | 'error' | 'accent' | 'neutral';
} {
  if (status === 'Connected' && note) {
    const lower = note.toLowerCase();
    if (lower.includes('suspended connection')) {
      return { label: 'Connection Suspended', variant: 'warning' };
    }
    if (lower.includes('reactivated connection')) {
      return { label: 'Connection Reactivated', variant: 'success' };
    }
    if (lower.includes('terminated connection')) {
      return { label: 'Connection Terminated', variant: 'error' };
    }
    if (lower.includes('approved plan change')) {
      return { label: 'Plan Changed', variant: 'accent' };
    }
  }
  return {
    label: formatOrderStatusLabel(status),
    variant: getOrderStatusVariant(status),
  };
}

export function OrderStatusPill({ status }: { status: OrderStatus | string }) {
  return (
    <StatusLabel variant={getOrderStatusVariant(status)} label={formatOrderStatusLabel(status)} />
  );
}

export function BillingStatusPill({ status }: { status: BillingStatus }) {
  switch (status) {
    case 'Paid':
      return <StatusLabel variant="success" label="Paid" />;
    case 'Unpaid':
      return <StatusLabel variant="error" label="Unpaid" />;
    case 'NotBilled':
      return <StatusLabel variant="neutral" label="Not Billed" />;
  }
}

export function CustomerStatusPill({
  status,
}: {
  status: CustomerStatus | string;
}) {
  if (status === 'ACTIVE') {
    return <StatusLabel variant="success" label="ACTIVE" />;
  }
  if (status === 'SUSPENDED') {
    return <StatusLabel variant="error" label="SUSPENDED" />;
  }
  return <StatusLabel variant="neutral" label={status} />;
}

export function PlanChangeStatusPill({ status }: { status: PlanChangeStatus | string }) {
  switch (status) {
    case 'Approved':
      return <StatusLabel variant="success" label="Approved" />;
    case 'Rejected':
      return <StatusLabel variant="error" label="Rejected" />;
    case 'Pending':
      return <StatusLabel variant="warning" label="Pending" />;
    default:
      return <StatusLabel variant="neutral" label={status} />;
  }
}

export function QueryStatusPill({ status }: { status: CustomerQueryStatus | string }) {
  switch (status) {
    case 'Answered':
      return <StatusLabel variant="success" label="Answered" />;
    case 'Closed':
      return <StatusLabel variant="neutral" label="Closed" />;
    case 'Open':
      return <StatusLabel variant="warning" label="Open" />;
    default:
      return <StatusLabel variant="neutral" label={status} />;
  }
}

export function OrderLifecycleStepper({ status }: { status: OrderStatus | string }) {
  if (status === 'Cancelled') return <StatusLabel variant="neutral" label="Cancelled before activation" />;
  const activeStep =
    status === 'Pending' || status === 'PendingInitialBilling'
      ? 0
      : status === 'SurveyPending' || status === 'SurveySubmitted' || status === 'NotFeasible' || status === 'Feasible'
        ? 1
        : status === 'PendingFinalBilling' || status === 'ReadyForInstallation' || status === 'InstallationSubmitted'
          ? 2
          : 3;

  const finalStepLabel =
    status === 'TemporarilyInactive'
      ? 'Suspended'
      : status === 'PermanentlyInactive'
        ? 'Terminated'
        : 'Active';

  const finalStepStatus =
    status === 'TemporarilyInactive'
      ? 'warning'
      : status === 'PermanentlyInactive'
        ? 'error'
        : undefined;

  return (
    <Stepper activeStep={activeStep} density="compact" label="Order progress">
      <Step step={0} label="Deposit" />
      <Step
        step={1}
        label={status === 'NotFeasible' ? 'Not Feasible' : 'Survey'}
        status={status === 'NotFeasible' ? 'error' : undefined}
      />
      <Step step={2} label="Install" />
      <Step step={3} label={finalStepLabel} status={finalStepStatus} />
    </Stepper>
  );
}

const DRAWER_RATING_OPTIONS = [
  { value: '5', label: '5 — Excellent' },
  { value: '4', label: '4 — Very Good' },
  { value: '3', label: '3 — Satisfactory' },
  { value: '2', label: '2 — Fair' },
  { value: '1', label: '1 — Needs Improvement' },
];

export interface OrderWorkflowSummaryData {
  requestedProductName?: string | null;
  depositCollected: number;
  depositRequired: number;
  depositStatus: string;
  additionalChargePaid: number;
  additionalChargeTotal: number;
}

export function OrderDetailDrawer({
  detail,
  isOpen,
  onOpenChange,
  isLoading = false,
  error = null,
  onSubmitFeedback,
  feedbackSubmitting = false,
  feedbackError = null,
  onDismissFeedbackError,
  isSuspended = false,
  workflowSummary = null,
  reportsCount = 0,
  reportsTabContent = null,
}: {
  detail: OrderDetailView | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  isLoading?: boolean;
  error?: string | null;
  onSubmitFeedback?: (orderCode: string, input: FeedbackInput) => Promise<boolean | void>;
  feedbackSubmitting?: boolean;
  feedbackError?: string | null;
  onDismissFeedbackError?: () => void;
  isSuspended?: boolean;
  workflowSummary?: OrderWorkflowSummaryData | null;
  reportsCount?: number;
  reportsTabContent?: ReactNode;
}) {
  const order = detail?.order ?? null;
  const req = order?.request ?? null;

  const [activeTab, setActiveTab] = useState<'overview' | 'reports'>('overview');
  const [drawerRating, setDrawerRating] = useState('5');
  const [drawerComment, setDrawerComment] = useState('');
  const [drawerCommentError, setDrawerCommentError] = useState<string | null>(null);
  const [prevOrderCode, setPrevOrderCode] = useState<string | null>(order?.code ?? null);
  if ((order?.code ?? null) !== prevOrderCode) {
    setPrevOrderCode(order?.code ?? null);
    setActiveTab('overview');
    setDrawerRating('5');
    setDrawerComment('');
    setDrawerCommentError(null);
  }

  const hasReportsTab = Boolean(reportsTabContent) && reportsCount > 0;
  const resolvedTab = hasReportsTab ? activeTab : 'overview';

  const handleDrawerFeedbackSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!order || !onSubmitFeedback || feedbackSubmitting) return;
    const trimmed = drawerComment.trim();
    if (!trimmed) {
      setDrawerCommentError('Please enter your service feedback comment.');
      return;
    }
    if (trimmed.length > 600) {
      setDrawerCommentError('Comment must be 600 characters or fewer.');
      return;
    }
    setDrawerCommentError(null);
    const result = await onSubmitFeedback(order.code, {
      rating: Number(drawerRating) || 5,
      comment: trimmed,
    });
    if (result !== false) {
      setDrawerComment('');
      setDrawerRating('5');
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label={order ? `Order ${order.code}` : 'Order Details'}
      width={620}
    >
      <Layout
        header={
          <DrawerHeader
            title={order ? `Order ${order.code}` : 'Order Details'}
            subtitle={req ? `${req.planName} · ${SERVICE_TYPE_LABEL[req.type]}` : undefined}
            endContent={order ? <OrderStatusPill status={order.status} /> : undefined}
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            {isLoading ? (
              <VStack gap={3} hAlign="center" padding={6}>
                <Spinner size="lg" label="Loading order details..." />
                <Text type="supporting">Loading order history and details...</Text>
              </VStack>
            ) : error ? (
              <ApiErrorBanner title="Failed to load order details" error={error} />
            ) : detail && order && req ? (
              <VStack gap={4}>
                <Card padding={4} variant="muted">
                  <OrderLifecycleStepper status={order.status} />
                </Card>

                {hasReportsTab && (
                  <SegmentedControl
                    label="Order details section"
                    value={resolvedTab}
                    onChange={(val) => setActiveTab(val as 'overview' | 'reports')}
                  >
                    <SegmentedControlItem value="overview" label="Overview & Timeline" />
                    <SegmentedControlItem
                      value="reports"
                      label={`Reports & Payments (${reportsCount})`}
                    />
                  </SegmentedControl>
                )}

                {resolvedTab === 'reports' && reportsTabContent ? (
                  reportsTabContent
                ) : (
                  <VStack gap={4}>
                    <MetadataList columns={2} title={<Heading level={4}>Order Summary</Heading>}>
                      <MetadataListItem label="Order ID">
                        <CopyableId value={order.code} label="Order ID" />
                      </MetadataListItem>
                      <MetadataListItem label="Account ID">
                        {order.accountId ? (
                          <CopyableId value={order.accountId} label="Account ID" />
                        ) : (
                          <Text type="supporting">Pending activation</Text>
                        )}
                      </MetadataListItem>
                      <MetadataListItem label="Service Plan">
                        {`${req.planName} (${formatUsd(req.price)})`}
                      </MetadataListItem>
                      <MetadataListItem label="Territory">City {req.cityCode}</MetadataListItem>
                      <MetadataListItem label="Installation Address">{req.address}</MetadataListItem>
                      {workflowSummary?.requestedProductName && (
                        <MetadataListItem label="Equipment">
                          {`${workflowSummary.requestedProductName} × ${req.connectionCount ?? 1}`}
                        </MetadataListItem>
                      )}
                      {workflowSummary && (
                        <MetadataListItem label="Security Deposit">
                          {`${formatUsd(workflowSummary.depositCollected)} / ${formatUsd(workflowSummary.depositRequired)} (${workflowSummary.depositStatus})`}
                        </MetadataListItem>
                      )}
                      {workflowSummary && workflowSummary.additionalChargeTotal > 0 && (
                        <MetadataListItem label="Post-Survey Charges">
                          {`${formatUsd(workflowSummary.additionalChargePaid)} / ${formatUsd(workflowSummary.additionalChargeTotal)}`}
                        </MetadataListItem>
                      )}
                      {req.type === 'D' && (
                        <MetadataListItem label="Existing Nexus Landline">
                          {req.hasNexusLandline ? 'Yes' : 'No'}
                        </MetadataListItem>
                      )}
                      <MetadataListItem label="Created">
                        <Timestamp value={order.createdAt} format="date_time" />
                      </MetadataListItem>
                      {order.activatedAt && (
                        <MetadataListItem label="Activated">
                          <Timestamp value={order.activatedAt} format="date_time" />
                        </MetadataListItem>
                      )}
                    </MetadataList>

                    <Divider />

                    <VStack gap={3}>
                      <Heading level={4}>Timeline</Heading>
                      {detail.history.length > 0 ? (
                        <List density="compact" hasDividers>
                          {detail.history.map((evt, index) => {
                            const display = resolveTimelineEventDisplay(evt.status, evt.note);
                            return (
                              <ListItem
                                key={`${evt.at}-${evt.status}-${index}`}
                                label={display.label}
                                description={
                                  <VStack gap={1}>
                                    <Text type="supporting">{evt.note || 'Status recorded'}</Text>
                                    {(evt.distanceOk != null ||
                                      evt.serverAvailable != null ||
                                      evt.landlineFeasible != null) && (
                                      <HStack gap={1.5} wrap="wrap">
                                        {evt.distanceOk != null && (
                                          <Token
                                            size="sm"
                                            color={evt.distanceOk ? 'green' : 'red'}
                                            label={evt.distanceOk ? 'Distance: OK' : 'Distance: Failed'}
                                          />
                                        )}
                                        {evt.serverAvailable != null && (
                                          <Token
                                            size="sm"
                                            color={evt.serverAvailable ? 'green' : 'red'}
                                            label={
                                              evt.serverAvailable
                                                ? 'Server: Available'
                                                : 'Server: Unavailable'
                                            }
                                          />
                                        )}
                                        {evt.landlineFeasible != null && (
                                          <Token
                                            size="sm"
                                            color={evt.landlineFeasible ? 'green' : 'red'}
                                            label={
                                              evt.landlineFeasible
                                                ? 'Landline: Feasible'
                                                : 'Landline: Not Feasible'
                                            }
                                          />
                                        )}
                                      </HStack>
                                    )}
                                    <Text type="supporting">
                                      By {evt.actor} · <Timestamp value={evt.at} format="date_time" />
                                    </Text>
                                  </VStack>
                                }
                                startContent={
                                  <StatusDot variant={display.variant} label={display.label} />
                                }
                              />
                            );
                          })}
                        </List>
                      ) : (
                        <EmptyState
                          title="No status events recorded"
                          description="Timeline entries will appear as the order progresses."
                          icon={<Icon icon="info" />}
                          isCompact
                        />
                      )}
                    </VStack>

                    {detail.feedback.length > 0 && (
                      <>
                        <Divider />
                        <VStack gap={3}>
                          <Heading level={4}>Customer Feedback</Heading>
                          {detail.feedback.map((fb, index) => (
                            <Section key={`${fb.createdAt}-${index}`} variant="muted" padding={4}>
                              <VStack gap={2}>
                                <HStack hAlign="between" vAlign="center">
                                  <Token color="green" label={`${fb.rating} / 5 Rating`} />
                                  <Text type="supporting">
                                    <Timestamp value={fb.createdAt} format="date_time" />
                                  </Text>
                                </HStack>
                                <Text type="body">{fb.comment}</Text>
                              </VStack>
                            </Section>
                          ))}
                        </VStack>
                      </>
                    )}

                    {onSubmitFeedback &&
                      order.status === 'Connected' &&
                      detail.feedback.length === 0 && (
                        <>
                          <Divider />
                          <VStack gap={3}>
                            <Heading level={4}>Submit Service Feedback</Heading>
                            <ApiErrorBanner
                              title="Feedback submission failed"
                              error={feedbackError}
                              onDismiss={onDismissFeedbackError}
                            />
                            <form onSubmit={(e) => void handleDrawerFeedbackSubmit(e)}>
                              <FormLayout>
                                <Selector
                                  label="Rating"
                                  isRequired
                                  isDisabled={isSuspended || feedbackSubmitting}
                                  options={DRAWER_RATING_OPTIONS}
                                  value={drawerRating}
                                  onChange={setDrawerRating}
                                />
                                <TextArea
                                  label="Comment"
                                  placeholder="Share installation quality or connection experience..."
                                  rows={3}
                                  maxLength={600}
                                  isRequired
                                  isDisabled={isSuspended || feedbackSubmitting}
                                  value={drawerComment}
                                  onChange={(val) => {
                                    setDrawerComment(val);
                                    setDrawerCommentError(null);
                                  }}
                                  status={
                                    drawerCommentError
                                      ? { type: 'error', message: drawerCommentError }
                                      : undefined
                                  }
                                />
                                <HStack hAlign="end">
                                  <Button
                                    type="submit"
                                    variant="primary"
                                    label="Submit Feedback"
                                    isLoading={feedbackSubmitting}
                                    isDisabled={isSuspended || feedbackSubmitting}
                                  />
                                </HStack>
                              </FormLayout>
                            </form>
                          </VStack>
                        </>
                      )}
                  </VStack>
                )}
              </VStack>
            ) : (
              <EmptyState
                title="No order selected"
                description="Choose an order from the list to inspect its details."
                icon={<Icon icon="info" />}
                isCompact
              />
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end">
              <Button label="Close" variant="secondary" onClick={() => onOpenChange(false)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Drawer>
  );
}

export function ApiErrorBanner({
  error,
  title = 'Request could not be completed',
  onDismiss,
}: {
  error: string | null | undefined;
  title?: string;
  onDismiss?: () => void;
}) {
  if (!error) return null;
  return (
    <Banner
      status="error"
      container="card"
      collapsible={false}
      title={title}
      description={error}
      isDismissable={Boolean(onDismiss)}
      onDismiss={onDismiss}
    />
  );
}

export function OfflineBanner({ onRetry }: { onRetry?: () => void }) {
  return (
    <Banner
      status="warning"
      container="section"
      collapsible={false}
      title="Backend API Unreachable"
      description="Could not reach the Nexus API service. Start the backend server and retry."
      endContent={
        onRetry ? (
          <Button size="sm" variant="secondary" label="Retry Connection" onClick={onRetry} />
        ) : undefined
      }
    />
  );
}

export function ServerTruncationBanner({
  shown,
  total,
  entityLabel,
}: {
  shown: number;
  total: number | null;
  entityLabel: string;
}) {
  if (total === null || total <= shown) return null;
  return (
    <Banner
      status="info"
      container="card"
      collapsible={false}
      title={`Showing first ${shown} of ${total} ${entityLabel}`}
      description="Refine your search or filters to narrow results beyond the server page cap."
    />
  );
}
