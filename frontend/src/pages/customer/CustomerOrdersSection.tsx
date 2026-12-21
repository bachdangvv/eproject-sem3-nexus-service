/**
 * Customer service orders directory, workflow tracking, detail inspection, and order feedback (/customer/orders).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  CopyableId,
  OrderDetailDrawer,
  OrderStatusPill,
  ServiceTypeToken,
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getOrderDetail, getOrders, getProfile, submitFeedback } from '../../services/customerApi';
import { getCustomerOrderWorkflow } from '../../services/orderWorkflowApi';
import type {
  CustomerProfileView,
  OrderDetailView,
  OrderStatus,
  OrderView,
  OrderWorkflowView,
} from '../../types/nexus';
import { WorkflowReportsPanel } from '../shared/OrderWorkflowDrawer';
import {
  FEEDBACK_RATING_OPTIONS,
  extractErrorMessage,
  type CustomerSectionProps,
  type OrderRow,
} from './customerTypes';

type OrderFilter = 'ALL' | OrderStatus;

const CUSTOMER_ORDER_STATUS_OPTIONS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'Pending', label: 'Pending Deposit' },
  { value: 'PendingInitialBilling', label: 'Stage 1 Confirm' },
  { value: 'SurveyPending', label: 'Survey Pending' },
  { value: 'SurveySubmitted', label: 'Survey Review' },
  { value: 'PendingFinalBilling', label: 'Stage 2 Confirm' },
  { value: 'ReadyForInstallation', label: 'Ready to Install' },
  { value: 'InstallationSubmitted', label: 'Activation Review' },
  { value: 'Feasible', label: 'Feasible (Legacy)' },
  { value: 'NotFeasible', label: 'Not Feasible' },
  { value: 'Connected', label: 'Connected' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export function CustomerOrdersSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: CustomerSectionProps): JSX.Element {
  const toast = useToast();

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [profile, setProfile] = useState<CustomerProfileView | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<OrderFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [detailOpen, setDetailOpen] = useState(false);
  const [orderDetail, setOrderDetail] = useState<OrderDetailView | null>(null);
  const [orderWorkflow, setOrderWorkflow] = useState<OrderWorkflowView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [feedbackDialogOrder, setFeedbackDialogOrder] = useState<OrderView | null>(null);
  const [feedbackRating, setFeedbackRating] = useState('5');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackCommentError, setFeedbackCommentError] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [submittedFeedbackCodes, setSubmittedFeedbackCodes] = useState<Record<string, boolean>>({});

  const isMountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const seqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const submittingFeedbackRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      const seq = ++seqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [orderList, profileData] = await Promise.all([getOrders(), getProfile()]);
        if (!isMountedRef.current || seq !== seqRef.current) return;
        setOrders(orderList);
        setProfile(profileData);
        onCountChange(orderList.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== seqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load service orders.'));
      } finally {
        if (isMountedRef.current && seq === seqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [onCountChange, onRefreshingChange],
  );

  useEffect(() => {
    const silent = hasLoadedRef.current && refreshTrigger > 0;
    hasLoadedRef.current = true;
    void loadData(silent);
  }, [loadData, refreshTrigger]);

  const isSuspended = profile?.status === 'SUSPENDED';

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'ALL' && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.code.toLowerCase().includes(q) ||
        order.request.planName.toLowerCase().includes(q) ||
        order.request.cityCode.toLowerCase().includes(q) ||
        (order.accountId ?? '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, statusFilter]);

  const orderRows = useMemo<OrderRow[]>(
    () => filteredOrders.map((o) => ({ ...o })),
    [filteredOrders],
  );
  const orderPagination = useClientPagination(orderRows, {
    resetKey: `${statusFilter}::${searchQuery.trim()}`,
  });

  const handleOpenDetail = async (order: OrderView) => {
    const seq = ++detailSeqRef.current;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setFeedbackError(null);
    setOrderDetail(null);
    setOrderWorkflow(null);
    try {
      const [detail, workflow] = await Promise.all([
        getOrderDetail(order.code),
        getCustomerOrderWorkflow(order.code).catch(() => null),
      ]);
      if (!isMountedRef.current || seq !== detailSeqRef.current) return;
      setOrderDetail(detail);
      setOrderWorkflow(workflow);
      if (detail.feedback.length > 0) {
        setSubmittedFeedbackCodes((prev) => ({ ...prev, [order.code]: true }));
      }
    } catch (err) {
      if (!isMountedRef.current || seq !== detailSeqRef.current) return;
      setDetailError(extractErrorMessage(err, 'Failed to load order details.'));
    } finally {
      if (isMountedRef.current && seq === detailSeqRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const handleDialogFeedbackSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!feedbackDialogOrder || submittingFeedbackRef.current || submittingFeedback) return;
    const trimmed = feedbackComment.trim();
    if (!trimmed) {
      setFeedbackCommentError('Please enter a feedback comment.');
      return;
    }
    if (trimmed.length > 600) {
      setFeedbackCommentError('Comment must be 600 characters or fewer.');
      return;
    }
    const code = feedbackDialogOrder.code;
    setFeedbackCommentError(null);
    setFeedbackError(null);
    submittingFeedbackRef.current = true;
    setSubmittingFeedback(true);
    try {
      await submitFeedback(code, {
        rating: Number(feedbackRating) || 5,
        comment: trimmed,
      });
      if (!isMountedRef.current) return;
      setSubmittedFeedbackCodes((prev) => ({ ...prev, [code]: true }));
      setOrders((prev) => prev.map((item) => (item.code === code ? { ...item, hasFeedback: true } : item)));
      setFeedbackDialogOrder(null);
      setFeedbackComment('');
      toast({ body: `Feedback submitted for order ${code}.` });
      if (orderDetail?.order.code === code) {
        const refreshSeq = ++detailSeqRef.current;
        try {
          const refreshed = await getOrderDetail(code);
          if (isMountedRef.current && refreshSeq === detailSeqRef.current) {
            setOrderDetail(refreshed);
          }
        } catch {
          // Non-fatal: feedback was already persisted and flagged locally
        }
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setFeedbackError(extractErrorMessage(err, 'Could not submit order feedback.'));
    } finally {
      submittingFeedbackRef.current = false;
      if (isMountedRef.current) {
        setSubmittingFeedback(false);
      }
    }
  };

  const orderColumns: TableColumn<OrderRow>[] = [
    {
      key: 'code',
      header: 'Order Code',
      width: pixel(175),
      renderCell: (o) => <CopyableId value={o.code} label="Order Code" />,
    },
    {
      key: 'plan',
      header: 'Service Plan',
      width: proportional(1.5, { minWidth: 175 }),
      renderCell: (o) => (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{o.request.planName}</Text>
            <ServiceTypeToken type={o.request.type} />
          </HStack>
          <Text type="supporting">
            City {o.request.cityCode} ·{' '}
            {(o.request.connectionCount ?? 1) > 1
              ? `${o.request.connectionCount} connections`
              : '1 connection'}
            {o.request.requestedProductName ? ` · ${o.request.requestedProductName}` : ''}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'price',
      header: 'Cycle Price',
      width: pixel(98),
      align: 'end',
      renderCell: (o) => (
        <Text weight="semibold" hasTabularNumbers>
          {formatUsd(o.request.price)}
        </Text>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(136),
      renderCell: (o) => <OrderStatusPill status={o.status} />,
    },
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(198),
      renderCell: (o) =>
        o.accountId ? (
          <CopyableId value={o.accountId} label="Account ID" />
        ) : (
          <Text type="supporting">Pending activation</Text>
        ),
    },
    {
      key: 'createdAt',
      header: 'Created',
      width: pixel(112),
      renderCell: (o) => <Timestamp value={o.createdAt} format="date" />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(165),
      align: 'end',
      renderCell: (o) => {
        const alreadySubmitted = Boolean(o.hasFeedback || submittedFeedbackCodes[o.code]);
        const canGiveFeedback = o.status === 'Connected' && !alreadySubmitted;

        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            {canGiveFeedback && (
              <Button
                size="sm"
                variant="primary"
                label="Feedback"
                isDisabled={isSuspended}
                onClick={() => {
                  setFeedbackDialogOrder(o);
                  setFeedbackRating('5');
                  setFeedbackComment('');
                  setFeedbackCommentError(null);
                  setFeedbackError(null);
                }}
              />
            )}
            <Button
              size="sm"
              variant="secondary"
              label="View"
              onClick={() => void handleOpenDetail(o)}
            />
          </HStack>
        );
      },
    },
  ];

  return (
    <VStack gap={5}>
      <ApiErrorBanner
        title="Failed to load orders"
        error={loadError}
        onDismiss={() => setLoadError(null)}
      />

      {isSuspended && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          title="Account Suspended"
          description="Your account is suspended. Submitting order feedback is disabled until an administrator reactivates your account."
        />
      )}

      <Card padding={5}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
            <HStack gap={2} vAlign="center">
              <Heading level={2}>Service Orders</Heading>
              <Badge variant="neutral" label={filteredOrders.length} />
            </HStack>

            <HStack gap={3} vAlign="center" wrap="wrap">
              <Selector
                label="Filter orders by status"
                isLabelHidden
                options={CUSTOMER_ORDER_STATUS_OPTIONS}
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as OrderFilter)}
                width={200}
              />
              <TextInput
                type="search"
                label="Search My Orders"
                isLabelHidden
                startIcon={<Icon icon="search" />}
                placeholder="Order code, plan, or account..."
                hasClear
                width={260}
                value={searchQuery}
                onChange={setSearchQuery}
              />
            </HStack>
          </HStack>

          {loading && orders.length === 0 ? (
            <Center padding={6}>
              <VStack gap={3} hAlign="center">
                <Spinner size="lg" label="Loading customer orders..." />
                <Text type="supporting">Loading service orders...</Text>
              </VStack>
            </Center>
          ) : (
            <>
              <Table<OrderRow>
                aria-label="Customer Service Orders"
                density="compact"
                dividers="rows"
                hasHover
                idKey="code"
                columns={orderColumns}
                data={orderPagination.paginatedItems}
                rowIndexStart={orderPagination.rowIndexStart}
                rowCount={orderPagination.totalItems}
                emptyState={
                  <EmptyState
                    title="No service orders found"
                    description="Service orders placed for your account at a Nexus Retail Outlet will appear here."
                    icon={<Icon icon="search" />}
                    isCompact
                  />
                }
              />
              <TablePaginationFooter
                page={orderPagination.page}
                pageSize={orderPagination.pageSize}
                totalItems={orderPagination.totalItems}
                onPageChange={orderPagination.setPage}
                onPageSizeChange={orderPagination.setPageSize}
                label="Customer orders pagination"
              />
            </>
          )}
        </VStack>
      </Card>

      <OrderDetailDrawer
        detail={orderDetail}
        isOpen={detailOpen}
        onOpenChange={setDetailOpen}
        isLoading={detailLoading}
        error={detailError}
        workflowSummary={
          orderWorkflow
            ? {
                requestedProductName: orderWorkflow.requestedProductName,
                depositCollected: orderWorkflow.depositCollected,
                depositRequired: orderWorkflow.depositRequired,
                depositStatus: orderWorkflow.depositStatus,
                additionalChargePaid: orderWorkflow.additionalChargePaid,
                additionalChargeTotal: orderWorkflow.additionalChargeTotal,
              }
            : null
        }
        reportsCount={
          orderWorkflow
            ? orderWorkflow.stagePayments.length +
              orderWorkflow.surveyReports.length +
              orderWorkflow.installationReports.length
            : 0
        }
        reportsTabContent={
          orderWorkflow ? (
            <WorkflowReportsPanel workflow={orderWorkflow} customerMode omitEmptySections />
          ) : null
        }
      />

      <Dialog
        isOpen={feedbackDialogOrder !== null}
        onOpenChange={(open) => {
          if (!open && !submittingFeedback) setFeedbackDialogOrder(null);
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={
                feedbackDialogOrder
                  ? `Service Feedback: ${feedbackDialogOrder.code}`
                  : 'Service Feedback'
              }
              subtitle="Rate your installation and connection quality."
              onOpenChange={(open) => {
                if (!open && !submittingFeedback) setFeedbackDialogOrder(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Feedback submission failed"
                  error={feedbackError}
                  onDismiss={() => setFeedbackError(null)}
                />
                <form
                  id="customer-order-feedback-form"
                  onSubmit={(e) => void handleDialogFeedbackSubmit(e)}
                >
                  <FormLayout>
                    <Selector
                      label="Rating"
                      isRequired
                      options={FEEDBACK_RATING_OPTIONS}
                      value={feedbackRating}
                      onChange={setFeedbackRating}
                    />
                    <TextArea
                      label="Comment"
                      placeholder="Describe your service installation and speed experience..."
                      rows={3}
                      maxLength={600}
                      isRequired
                      value={feedbackComment}
                      onChange={(val) => {
                        setFeedbackComment(val);
                        setFeedbackCommentError(null);
                      }}
                      status={
                        feedbackCommentError
                          ? { type: 'error', message: feedbackCommentError }
                          : undefined
                      }
                    />
                  </FormLayout>
                </form>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="ghost"
                  label="Cancel"
                  isDisabled={submittingFeedback}
                  onClick={() => setFeedbackDialogOrder(null)}
                />
                <Button
                  type="submit"
                  form="customer-order-feedback-form"
                  variant="primary"
                  label="Submit Feedback"
                  isLoading={submittingFeedback}
                  isDisabled={submittingFeedback || isSuspended}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </VStack>
  );
}
