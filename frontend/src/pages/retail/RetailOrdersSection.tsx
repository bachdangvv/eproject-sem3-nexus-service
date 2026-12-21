/**
 * Retail service order directory, 5-criteria advanced search, and customer feedback section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { OrderAdvancedSearchPanel } from '../../components/OrderAdvancedSearchPanel';
import {
  PortalCredentialsBanner,
  type IssuedPortalCredentials,
} from '../../components/PortalCredentialsBanner';
import {
  ApiErrorBanner,
  CopyableId,
  formatUsd,
  OrderDetailDrawer,
  OrderStatusPill,
  ServerTruncationBanner,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCollectionTotalCount } from '../../services/apiClient';
import {
  getOrderDetail,
  getOrders,
  searchOrders,
  submitFeedback,
} from '../../services/operationsApi';
import {
  getOrderWorkflow,
  submitFinalPayment,
  submitInitialPayment,
} from '../../services/orderWorkflowApi';
import { WorkflowReportsPanel } from '../shared/OrderWorkflowDrawer';
import { CreateServiceOrderDrawer, TariffPlansDrawer } from './RetailOrderDrawers';
import {
  DEFAULT_ADVANCED_SEARCH_FILTERS,
  type OrderAdvancedSearchFilters,
  type OrderDetailView,
  type OrderView,
  type OrderWorkflowView,
} from '../../types/nexus';
import {
  extractErrorMessage,
  extractFieldErrors,
  FEEDBACK_RATING_OPTIONS,
  isValidOrderCode,
  ORDER_STATUS_FILTER_ITEMS,
  type OrderRow,
  type OrderStatusFilter,
  type RetailSectionProps,
} from './retailTypes';

interface FeedbackFieldErrors {
  rating?: string;
  comment?: string;
}

export function RetailOrdersSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: RetailSectionProps): JSX.Element {
  const toast = useToast();

  const [orders, setOrders] = useState<OrderView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [orderDetail, setOrderDetail] = useState<OrderDetailView | null>(null);
  const [orderWorkflow, setOrderWorkflow] = useState<OrderWorkflowView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [feedbackOrder, setFeedbackOrder] = useState<OrderView | null>(null);
  const [feedbackRating, setFeedbackRating] = useState('5');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackFieldErrors, setFeedbackFieldErrors] = useState<FeedbackFieldErrors>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [submittedFeedbackCodes, setSubmittedFeedbackCodes] = useState<Record<string, boolean>>({});

  // Stage 1 / Stage 2 payment submission state
  const [stagePayTarget, setStagePayTarget] = useState<{
    order: OrderView;
    stage: 'initial' | 'final';
    amountDue: number;
  } | null>(null);
  const [stagePayMethod, setStagePayMethod] = useState('Cash');
  const [stagePayReference, setStagePayReference] = useState('');
  const [stagePayNote, setStagePayNote] = useState('');
  const [stagePayError, setStagePayError] = useState<string | null>(null);
  const [stagePaySubmitting, setStagePaySubmitting] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isTariffsOpen, setIsTariffsOpen] = useState(false);
  const [lastCreatedOrder, setLastCreatedOrder] = useState<OrderView | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedPortalCredentials | null>(null);

  const [isAdvancedSearchOpen, setIsAdvancedSearchOpen] = useState(false);
  const [isAdvancedSearchActive, setIsAdvancedSearchActive] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<OrderAdvancedSearchFilters>(
    DEFAULT_ADVANCED_SEARCH_FILTERS,
  );
  const [searchExecutionId, setSearchExecutionId] = useState(0);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const submittingFeedbackRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const trimmedSearch = searchInput.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmedSearch);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmedSearch]);

  const exactServerCode = useMemo(
    () => (isValidOrderCode(debouncedSearch) ? debouncedSearch.trim().toUpperCase() : undefined),
    [debouncedSearch],
  );

  const fetchOrders = useCallback(
    async (
      status: OrderStatusFilter,
      exactCode: string | undefined,
      silent = false,
    ) => {
      if (!isMountedRef.current) return;
      const seq = ++requestSeqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const data = await getOrders({
          status: status === 'ALL' ? undefined : status,
          code: exactCode,
        });
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setOrders(data);
        setServerTotal(getCollectionTotalCount(data));
        onCountChange(data.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load retail orders.'));
      } finally {
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [onCountChange, onRefreshingChange],
  );

  const runAdvancedSearchQuery = useCallback(
    async (
      filters: OrderAdvancedSearchFilters,
      status: OrderStatusFilter,
      silent = false,
    ) => {
      if (!isMountedRef.current) return;
      const seq = ++requestSeqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const data = await searchOrders({
          code: filters.code,
          customerName: filters.customerName,
          serviceType: filters.serviceType,
          phone: filters.phone,
          fromDate: filters.fromDate,
          toDate: filters.toDate,
          status: status === 'ALL' ? undefined : status,
        });
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setOrders(data);
        setServerTotal(getCollectionTotalCount(data));
        onCountChange(data.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to execute advanced search.'));
      } finally {
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [onCountChange, onRefreshingChange],
  );

  useEffect(() => {
    const isSilent = hasLoadedOnceRef.current && refreshTrigger > 0;
    hasLoadedOnceRef.current = true;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled && isMountedRef.current) {
        if (isAdvancedSearchActive) {
          return runAdvancedSearchQuery(advancedFilters, statusFilter, isSilent);
        }
        return fetchOrders(statusFilter, exactServerCode, isSilent);
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [
    advancedFilters,
    exactServerCode,
    fetchOrders,
    isAdvancedSearchActive,
    refreshTrigger,
    runAdvancedSearchQuery,
    searchExecutionId,
    statusFilter,
  ]);

  const filteredOrders = useMemo<OrderRow[]>(() => {
    const needle = trimmedSearch.toLowerCase();
    return orders
      .filter((order) => {
        if (!needle) return true;
        return (
          order.code.toLowerCase().includes(needle) ||
          order.request.customerName.toLowerCase().includes(needle) ||
          order.request.planName.toLowerCase().includes(needle) ||
          (order.accountId ? order.accountId.toLowerCase().includes(needle) : false)
        );
      })
      .map((order) => ({ ...order }));
  }, [orders, trimmedSearch]);

  const handleExecuteAdvancedSearch = (filters: OrderAdvancedSearchFilters) => {
    setAdvancedFilters(filters);
    setIsAdvancedSearchActive(true);
    setSearchExecutionId((c) => c + 1);
  };

  const handleResetAdvancedSearch = () => {
    setIsAdvancedSearchActive(false);
    setAdvancedFilters(DEFAULT_ADVANCED_SEARCH_FILTERS);
    setSearchExecutionId((c) => c + 1);
  };

  const hasActiveAdvancedFilters = Boolean(
    advancedFilters.code.trim() ||
      advancedFilters.customerName.trim() ||
      (advancedFilters.serviceType && advancedFilters.serviceType !== 'ALL') ||
      advancedFilters.fromDate.trim() ||
      advancedFilters.toDate.trim() ||
      advancedFilters.phone.trim(),
  );

  const hasAnyFilter =
    statusFilter !== 'ALL' || Boolean(trimmedSearch) || hasActiveAdvancedFilters || isAdvancedSearchActive;

  const pagination = useClientPagination(filteredOrders, {
    resetKey: `${statusFilter}::${trimmedSearch.toLowerCase()}::${searchExecutionId}`,
  });

  const handleOpenDetail = async (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;

    const seq = ++detailSeqRef.current;
    setDetailOpen(true);
    setOrderDetail(null);
    setOrderWorkflow(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const [detail, workflow] = await Promise.all([
        getOrderDetail(normalized),
        getOrderWorkflow(normalized).catch(() => null),
      ]);
      if (!isMountedRef.current || seq !== detailSeqRef.current) return;
      setOrderDetail(detail);
      setOrderWorkflow(workflow);
    } catch (err) {
      if (!isMountedRef.current || seq !== detailSeqRef.current) return;
      setDetailError(extractErrorMessage(err, `Could not load details for order ${normalized}.`));
    } finally {
      if (isMountedRef.current && seq === detailSeqRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const handleDetailOpenChange = (open: boolean) => {
    setDetailOpen(open);
    if (!open) {
      detailSeqRef.current += 1;
      setDetailLoading(false);
    }
  };

  const openFeedbackDialog = (order: OrderView) => {
    if (order.status !== 'Connected') return;
    setFeedbackOrder(order);
    setFeedbackRating('5');
    setFeedbackComment('');
    setFeedbackFieldErrors({});
    setFeedbackError(null);
  };

  const handleFeedbackSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingFeedbackRef.current || submittingFeedback || !feedbackOrder) return;

    const errors: FeedbackFieldErrors = {};
    const parsedRating = Number(feedbackRating);
    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      errors.rating = 'Select a rating between 1 and 5.';
    }

    const trimmedComment = feedbackComment.trim();
    if (!trimmedComment) {
      errors.comment = 'Feedback comment is required.';
    } else if (trimmedComment.length > 600) {
      errors.comment = 'Feedback comment must be 600 characters or fewer.';
    }

    setFeedbackFieldErrors(errors);
    setFeedbackError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const targetCode = feedbackOrder.code;
    submittingFeedbackRef.current = true;
    setSubmittingFeedback(true);
    try {
      await submitFeedback(targetCode, {
        rating: parsedRating,
        comment: trimmedComment,
      });
      if (!isMountedRef.current) return;
      setSubmittedFeedbackCodes((prev) => ({ ...prev, [targetCode]: true }));
      setOrders((prev) =>
        prev.map((item) => (item.code === targetCode ? { ...item, hasFeedback: true } : item)),
      );
      setFeedbackOrder(null);
      toast({
        body: `Recorded ${parsedRating}/5 feedback for order ${targetCode}.`,
      });
      if (detailOpen && orderDetail?.order.code === targetCode) {
        void handleOpenDetail(targetCode);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const serverFields = extractFieldErrors(err);
      setFeedbackFieldErrors((prev) => ({
        ...prev,
        rating: serverFields.rating ?? prev.rating,
        comment: serverFields.comment ?? prev.comment,
      }));
      setFeedbackError(extractErrorMessage(err, 'Could not record customer feedback.'));
    } finally {
      submittingFeedbackRef.current = false;
      if (isMountedRef.current) {
        setSubmittingFeedback(false);
      }
    }
  };

  const columns: TableColumn<OrderRow>[] = [
    {
      key: 'code',
      header: 'Order / Account',
      width: proportional(1.4, { minWidth: 165 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <CopyableId value={row.code} label="Order ID" />
          {row.accountId && <CopyableId value={row.accountId} label="Account ID" />}
        </VStack>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      width: proportional(1.2, { minWidth: 115 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.request.customerName}</Text>
          <Text type="supporting">City {row.request.cityCode}</Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Plan',
      width: proportional(1.1, { minWidth: 135 }),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          <Text type="body">{row.request.planName}</Text>
          <ServiceTypeToken type={row.request.type} />
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(155),
      renderCell: (row) => <OrderStatusPill status={row.status} />,
    },
    {
      key: 'createdAt',
      header: 'Placed',
      width: pixel(135),
      renderCell: (row) => <Timestamp value={row.createdAt} format="date_time" />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(235),
      align: 'end',
      renderCell: (row) => {
        const depositRemaining = Math.max(0, row.deposit?.remainingToCollect ?? 0);
        const stage2Remaining = Math.max(
          0,
          (row.additionalChargeTotal ?? 0) - (row.additionalChargePaid ?? 0),
        );
        const alreadyRated = Boolean(row.hasFeedback || submittedFeedbackCodes[row.code]);
        const canRecordFeedback = row.status === 'Connected' && !alreadyRated;

        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            {row.status === 'Pending' && (
              <Button
                size="sm"
                variant="primary"
                label={depositRemaining === 0 ? 'Submit Waiver' : 'Submit Deposit'}
                onClick={() => {
                  setStagePayTarget({ order: row, stage: 'initial', amountDue: depositRemaining });
                  setStagePayMethod(depositRemaining === 0 ? 'Waiver' : 'Cash');
                  setStagePayReference(depositRemaining === 0 ? `WAIVER-${row.code}` : '');
                  setStagePayNote('');
                  setStagePayError(null);
                }}
              />
            )}
            {row.status === 'PendingFinalBilling' && stage2Remaining > 0 && (
              <Button
                size="sm"
                variant={row.hasPendingStage2Payment ? 'secondary' : 'primary'}
                label={row.hasPendingStage2Payment ? 'Awaiting Billing' : 'Submit Stage 2'}
                isDisabled={Boolean(row.hasPendingStage2Payment)}
                onClick={() => {
                  if (row.hasPendingStage2Payment) return;
                  setStagePayTarget({ order: row, stage: 'final', amountDue: stage2Remaining });
                  setStagePayMethod('Cash');
                  setStagePayReference('');
                  setStagePayNote('');
                  setStagePayError(null);
                }}
              />
            )}
            {canRecordFeedback && (
              <Button
                size="sm"
                variant="primary"
                label="Feedback"
                onClick={() => openFeedbackDialog(row)}
              />
            )}
            <Button
              size="sm"
              variant="secondary"
              label="View"
              onClick={() => void handleOpenDetail(row.code)}
            />
          </HStack>
        );
      },
    },
  ];

  return (
    <Card padding={6}>
      <VStack gap={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Selector
              label="Filter orders by status"
              isLabelHidden
              options={ORDER_STATUS_FILTER_ITEMS}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as OrderStatusFilter)}
              width={185}
            />
            <TextInput
              type="search"
              label="Search Orders"
              isLabelHidden
              placeholder="Search order, customer, account..."
              startIcon={<Icon icon="search" />}
              hasClear
              width={280}
              value={searchInput}
              onChange={(value) => {
                setSearchInput(value);
                if (value === '') {
                  setDebouncedSearch('');
                }
              }}
              onEnter={() => setDebouncedSearch(trimmedSearch)}
            />
            <Button
              variant={isAdvancedSearchOpen ? 'secondary' : 'ghost'}
              label={isAdvancedSearchOpen ? 'Simple' : 'Advanced'}
              icon={<Icon icon="funnel" />}
              onClick={() => setIsAdvancedSearchOpen((prev) => !prev)}
            />
          </HStack>

          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              variant="secondary"
              label="View Tariff Plans"
              onClick={() => setIsTariffsOpen(true)}
            />
            <Button
              variant="primary"
              label="Create Order"
              onClick={() => setIsCreateOpen(true)}
            />
          </HStack>
        </HStack>

        {lastCreatedOrder ? (
          <Banner
            status="success"
            container="card"
            collapsible={false}
            isDismissable
            onDismiss={() => setLastCreatedOrder(null)}
            title={`Order ${lastCreatedOrder.code} Created`}
            description={`Walk-in order for ${lastCreatedOrder.request.customerName} (${lastCreatedOrder.request.planName}) is ready for Stage 1 deposit.`}
            endContent={
              <HStack gap={2} vAlign="center">
                <CopyableId value={lastCreatedOrder.code} label="Order ID" />
                {lastCreatedOrder.status === 'Pending' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    label={
                      Math.max(0, lastCreatedOrder.deposit?.remainingToCollect ?? 0) === 0
                        ? 'Submit Bulk Waiver'
                        : 'Submit Stage 1 Deposit'
                    }
                    onClick={() => {
                      const remaining = Math.max(
                        0,
                        lastCreatedOrder.deposit?.remainingToCollect ?? 0,
                      );
                      setStagePayTarget({
                        order: lastCreatedOrder,
                        stage: 'initial',
                        amountDue: remaining,
                      });
                      setStagePayMethod(remaining === 0 ? 'Waiver' : 'Cash');
                      setStagePayReference(remaining === 0 ? `WAIVER-${lastCreatedOrder.code}` : '');
                      setStagePayNote('');
                      setStagePayError(null);
                    }}
                  />
                )}
              </HStack>
            }
          />
        ) : null}

        <PortalCredentialsBanner
          credentials={issuedCredentials}
          onDismiss={() => setIssuedCredentials(null)}
        />

        {isAdvancedSearchOpen && (
          <OrderAdvancedSearchPanel
            filters={advancedFilters}
            onChange={setAdvancedFilters}
            onSearch={(f) => handleExecuteAdvancedSearch(f)}
            onReset={handleResetAdvancedSearch}
            isLoading={loading}
          />
        )}

        <ApiErrorBanner
          title="Orders lookup error"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />
        <ServerTruncationBanner shown={orders.length} total={serverTotal} entityLabel="orders" />

        {loading && orders.length === 0 ? (
          <Center padding={8}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading orders..." />
              <Text type="supporting">Loading retail service orders...</Text>
            </VStack>
          </Center>
        ) : (
          <>
            <Table<OrderRow>
              aria-label="Retail Service Orders"
              density="compact"
              dividers="rows"
              hasHover
              idKey="code"
              columns={columns}
              data={pagination.paginatedItems}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
              emptyState={
                <EmptyState
                  title="No matching orders"
                  description={
                    hasAnyFilter
                      ? 'Try clearing the search query or resetting filters.'
                      : 'No service orders have been placed yet. Click Create Order above to create a walk-in order.'
                  }
                  icon={<Icon icon="info" />}
                  actions={
                    hasAnyFilter ? (
                      <Button
                        variant="secondary"
                        label="Reset Filters"
                        onClick={() => {
                          setStatusFilter('ALL');
                          setSearchInput('');
                          setDebouncedSearch('');
                          setIsAdvancedSearchActive(false);
                          setAdvancedFilters(DEFAULT_ADVANCED_SEARCH_FILTERS);
                          setSearchExecutionId((c) => c + 1);
                        }}
                      />
                    ) : undefined
                  }
                />
              }
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Retail orders pagination"
            />
          </>
        )}
      </VStack>

      <OrderDetailDrawer
        detail={orderDetail}
        isOpen={detailOpen}
        onOpenChange={handleDetailOpenChange}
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
            <WorkflowReportsPanel workflow={orderWorkflow} omitEmptySections />
          ) : null
        }
      />

      <Dialog
        isOpen={feedbackOrder !== null}
        onOpenChange={(open) => {
          if (!open && !submittingFeedback) setFeedbackOrder(null);
        }}
        purpose="form"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={
                feedbackOrder ? `Record Feedback · ${feedbackOrder.code}` : 'Record Feedback'
              }
              subtitle={
                feedbackOrder
                  ? `${feedbackOrder.request.customerName} — ${feedbackOrder.request.planName}`
                  : 'Submit customer rating and comments for a Connected order.'
              }
              onOpenChange={(open) => {
                if (!open && !submittingFeedback) setFeedbackOrder(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Could not submit feedback"
                  error={feedbackError}
                  onDismiss={() => setFeedbackError(null)}
                />

                <form id="record-feedback-form" onSubmit={(e) => void handleFeedbackSubmit(e)}>
                  <FormLayout>
                    <RadioList
                      orientation="horizontal"
                      label="Customer Satisfaction Rating (1–5)"
                      description="1 = Poor, 2 = Fair, 3 = Good, 4 = Very Good, 5 = Excellent"
                      isRequired
                      value={feedbackRating}
                      onChange={(value) => {
                        setFeedbackRating(value);
                        setFeedbackFieldErrors((prev) => ({ ...prev, rating: undefined }));
                      }}
                      status={
                        feedbackFieldErrors.rating
                          ? { type: 'error', message: feedbackFieldErrors.rating }
                          : undefined
                      }
                    >
                      {FEEDBACK_RATING_OPTIONS.map((option) => (
                        <RadioListItem
                          key={option.value}
                          value={option.value}
                          label={option.label}
                        />
                      ))}
                    </RadioList>

                    <TextArea
                      label="Feedback Comment"
                      placeholder="Summarize customer satisfaction with installation, connection stability, and service..."
                      isRequired
                      rows={4}
                      maxLength={600}
                      value={feedbackComment}
                      onChange={(value) => {
                        setFeedbackComment(value);
                        setFeedbackFieldErrors((prev) => ({ ...prev, comment: undefined }));
                      }}
                      status={
                        feedbackFieldErrors.comment
                          ? { type: 'error', message: feedbackFieldErrors.comment }
                          : feedbackComment.trim().length > 600
                            ? {
                              type: 'error',
                              message: 'Feedback comment must be 600 characters or fewer.',
                            }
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
                  onClick={() => setFeedbackOrder(null)}
                />
                <Button
                  type="submit"
                  form="record-feedback-form"
                  variant="primary"
                  label="Submit Feedback"
                  isLoading={submittingFeedback}
                  isDisabled={submittingFeedback}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Step 2 / Step 6 Stage Payment Submission Dialog */}
      <Dialog
        isOpen={Boolean(stagePayTarget)}
        onOpenChange={(open) => {
          if (!open && !stagePaySubmitting) setStagePayTarget(null);
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={
                stagePayTarget?.stage === 'initial'
                  ? `Stage 1 Deposit · ${stagePayTarget.order.code}`
                  : `Stage 2 Post-Survey Payment · ${stagePayTarget?.order.code ?? ''}`
              }
              subtitle={
                stagePayTarget
                  ? `Amount to submit for Billing confirmation: ${formatUsd(stagePayTarget.amountDue)}`
                  : undefined
              }
              onOpenChange={(open) => {
                if (!open && !stagePaySubmitting) setStagePayTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Payment submission failed"
                  error={stagePayError}
                  onDismiss={() => setStagePayError(null)}
                />
                <FormLayout>
                  <Selector
                    label="Payment Method"
                    options={
                      stagePayTarget?.amountDue === 0
                        ? [{ value: 'Waiver', label: '100% Bulk Waiver ($0)' }]
                        : [
                            { value: 'Cash', label: 'Cash' },
                            { value: 'BankTransfer', label: 'Bank Transfer' },
                            { value: 'Cheque', label: 'Cheque' },
                          ]
                    }
                    value={stagePayMethod}
                    onChange={setStagePayMethod}
                  />
                  <TextInput
                    label="Receipt Reference"
                    value={stagePayReference}
                    onChange={setStagePayReference}
                    placeholder="e.g. RCP-101-0001"
                    isRequired
                  />
                  <TextArea
                    label="Note (optional)"
                    value={stagePayNote}
                    onChange={setStagePayNote}
                    placeholder="Outlet counter receipt notes..."
                  />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="ghost"
                  label="Cancel"
                  isDisabled={stagePaySubmitting}
                  onClick={() => setStagePayTarget(null)}
                />
                <Button
                  variant="primary"
                  label="Submit to Billing"
                  isLoading={stagePaySubmitting}
                  isDisabled={stagePaySubmitting || !stagePayReference.trim()}
                  onClick={async () => {
                    if (!stagePayTarget) return;
                    setStagePaySubmitting(true);
                    setStagePayError(null);
                    try {
                      if (stagePayTarget.stage === 'initial') {
                        await submitInitialPayment(stagePayTarget.order.code, {
                          amount: stagePayTarget.amountDue,
                          method: stagePayMethod,
                          reference: stagePayReference,
                          note: stagePayNote,
                        });
                        if (!isMountedRef.current) return;
                        setLastCreatedOrder((prev) =>
                          prev && prev.code === stagePayTarget.order.code ? null : prev,
                        );
                        toast({
                          body: `Submitted Stage 1 deposit for ${stagePayTarget.order.code} to Billing for confirmation.`,
                        });
                      } else {
                        await submitFinalPayment(stagePayTarget.order.code, {
                          amount: stagePayTarget.amountDue,
                          method: stagePayMethod,
                          reference: stagePayReference,
                          note: stagePayNote,
                        });
                        if (!isMountedRef.current) return;
                        toast({
                          body: `Submitted Stage 2 payment for ${stagePayTarget.order.code} to Billing for confirmation.`,
                        });
                      }
                      setStagePayTarget(null);
                      if (isAdvancedSearchActive) {
                        void runAdvancedSearchQuery(advancedFilters, statusFilter, true);
                      } else {
                        void fetchOrders(statusFilter, exactServerCode, true);
                      }
                    } catch (err) {
                      if (!isMountedRef.current) return;
                      setStagePayError(
                        err instanceof Error ? err.message : 'Unable to submit payment.',
                      );
                    } finally {
                      if (isMountedRef.current) {
                        setStagePaySubmitting(false);
                      }
                    }
                  }}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <CreateServiceOrderDrawer
        isOpen={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        onCredentialsIssued={setIssuedCredentials}
        onOrderCreated={(order, creds) => {
          setLastCreatedOrder(order);
          if (creds) {
            setIssuedCredentials(creds);
          }
          if (isAdvancedSearchActive) {
            void runAdvancedSearchQuery(advancedFilters, statusFilter, true);
          } else {
            void fetchOrders(statusFilter, exactServerCode, true);
          }
        }}
      />

      <TariffPlansDrawer isOpen={isTariffsOpen} onOpenChange={setIsTariffsOpen} />
    </Card>
  );
}
