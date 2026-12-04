/**
 * Retail service order directory, 5-criteria advanced search, and customer feedback section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ActionIconButton } from '../../components/ActionIconButton';
import { OrderAdvancedSearchPanel } from '../../components/OrderAdvancedSearchPanel';
import {
  ApiErrorBanner,
  CopyableId,
  formatUsd,
  OrderDetailDrawer,
  OrderStatusPill,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { WorkflowReportsDialog } from '../../components/WorkflowReportsDialog';
import { useClientPagination } from '../../hooks/useClientPagination';
import {
  getOrderDetail,
  getOrders,
  searchOrders,
  submitFeedback,
} from '../../services/operationsApi';
import { collectUpfrontPayment, getWorkflowOrder } from '../../services/workflowApi';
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
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [orderDetail, setOrderDetail] = useState<OrderDetailView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [feedbackOrder, setFeedbackOrder] = useState<OrderView | null>(null);
  const [feedbackRating, setFeedbackRating] = useState('5');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackFieldErrors, setFeedbackFieldErrors] = useState<FeedbackFieldErrors>({});
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const [upfrontTarget, setUpfrontTarget] = useState<OrderWorkflowView | null>(null);
  const [upfrontMethod, setUpfrontMethod] = useState('Cash');
  const [upfrontReference, setUpfrontReference] = useState('');
  const [upfrontNote, setUpfrontNote] = useState('');
  const [upfrontBusy, setUpfrontBusy] = useState(false);
  const [upfrontError, setUpfrontError] = useState<string | null>(null);
  const [reportCode, setReportCode] = useState<string | null>(null);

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

  const handleExecuteAdvancedSearch = async (filters: OrderAdvancedSearchFilters) => {
    setIsAdvancedSearchActive(true);
    await runAdvancedSearchQuery(filters, statusFilter, false);
    if (isMountedRef.current) {
      setSearchExecutionId((c) => c + 1);
    }
  };

  const handleResetAdvancedSearch = () => {
    setIsAdvancedSearchActive(false);
    setAdvancedFilters(DEFAULT_ADVANCED_SEARCH_FILTERS);
    setSearchExecutionId((c) => c + 1);
    void fetchOrders(statusFilter, exactServerCode, false);
  };

  const hasActiveAdvancedFilters = Boolean(
    advancedFilters.code.trim() ||
      advancedFilters.customerName.trim() ||
      (advancedFilters.serviceType && advancedFilters.serviceType !== 'ALL') ||
      advancedFilters.fromDate.trim() ||
      advancedFilters.toDate.trim() ||
      advancedFilters.phone.trim(),
  );

  const hasAnyFilter = statusFilter !== 'ALL' || Boolean(trimmedSearch) || hasActiveAdvancedFilters;

  const pagination = useClientPagination(filteredOrders, {
    resetKey: `${statusFilter}::${trimmedSearch.toLowerCase()}::${searchExecutionId}`,
  });

  const handleOpenDetail = async (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;

    const seq = ++detailSeqRef.current;
    setDetailOpen(true);
    setOrderDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const detail = await getOrderDetail(normalized);
      if (!isMountedRef.current || seq !== detailSeqRef.current) return;
      setOrderDetail(detail);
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

  const openUpfrontDialog = async (code: string) => {
    setUpfrontError(null);
    setUpfrontMethod('Cash');
    setUpfrontReference(`UPF-${code}`);
    setUpfrontNote('');
    try {
      const wf = await getWorkflowOrder(code);
      setUpfrontTarget(wf);
    } catch (err) {
      toast({ body: extractErrorMessage(err, 'Unable to load order payment breakdown.') });
    }
  };

  const handleConfirmUpfront = async () => {
    if (!upfrontTarget) return;
    setUpfrontBusy(true);
    setUpfrontError(null);
    try {
      await collectUpfrontPayment(upfrontTarget.code, {
        method: upfrontMethod,
        reference: upfrontReference.trim() || undefined,
        note: upfrontNote.trim() || undefined,
      });
      toast({
        body: `Upfront payment (${formatUsd(upfrontTarget.upfrontTotalAmount)}) collected for ${upfrontTarget.code}. Ready for Technical site survey.`,
      });
      setUpfrontTarget(null);
      void fetchOrders(statusFilter, debouncedSearch, true);
    } catch (err) {
      setUpfrontError(extractErrorMessage(err, 'Unable to record upfront payment.'));
    } finally {
      setUpfrontBusy(false);
    }
  };

  const columns: TableColumn<OrderRow>[] = [
    {
      key: 'code',
      header: 'Order ID',
      width: pixel(205),
      renderCell: (row) => <CopyableId value={row.code} label="Order ID" />,
    },
    {
      key: 'customer',
      header: 'Customer',
      width: proportional(1.5, { minWidth: 120 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.request.customerName}</Text>
          <Text type="supporting">City {row.request.cityCode}</Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Service Plan',
      width: proportional(1.3, { minWidth: 120 }),
      renderCell: (row) => (
        <VStack gap={1}>
          <Text type="body">{row.request.planName}</Text>
          <ServiceTypeToken type={row.request.type} />
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status & Upfront',
      width: pixel(180),
      renderCell: (row) => (
        <VStack gap={1}>
          <OrderStatusPill status={row.status} />
          {row.status === 'Pending' && (
            <Token
              size="sm"
              color={row.upfrontPaid ? 'green' : 'orange'}
              label={
                row.upfrontPaid
                  ? 'Upfront Paid'
                  : `Due ${formatUsd(row.upfrontTotalAmount ?? 0)}`
              }
            />
          )}
        </VStack>
      ),
    },
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(245),
      renderCell: (row) =>
        row.accountId ? (
          <CopyableId value={row.accountId} label="Account ID" />
        ) : (
          <Text type="supporting">Pending activation</Text>
        ),
    },
    {
      key: 'createdAt',
      header: 'Placed',
      width: pixel(148),
      renderCell: (row) => <Timestamp value={row.createdAt} format="date_time" />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(140),
      align: 'end',
      renderCell: (row) => (
        <HStack gap={1.5} hAlign="end" wrap="nowrap">
          <ActionIconButton
            action="view"
            variant="secondary"
            label="View order"
            onClick={() => void handleOpenDetail(row.code)}
          />
          {row.status === 'Pending' && !row.upfrontPaid && (
            <ActionIconButton
              action="pay"
              variant="primary"
              label="Collect Upfront Payment"
              onClick={() => void openUpfrontDialog(row.code)}
            />
          )}
          {(row.hasSurveyReport || row.hasInstallationReport) && (
            <ActionIconButton
              action="reports"
              variant="secondary"
              label="View & Print Reports"
              onClick={() => setReportCode(row.code)}
            />
          )}
          {row.status === 'Connected' && (
            <ActionIconButton
              action="feedback"
              variant="primary"
              label="Record Feedback"
              onClick={() => openFeedbackDialog(row)}
            />
          )}
        </HStack>
      ),
    },
  ];

  return (
    <Card padding={6}>
      <VStack gap={5}>
        <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <SegmentedControl
              label="Filter orders by status"
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as OrderStatusFilter)}
            >
              {ORDER_STATUS_FILTER_ITEMS.map((item) => (
                <SegmentedControlItem
                  key={item.value}
                  value={item.value}
                  label={item.label}
                />
              ))}
            </SegmentedControl>
            <Badge variant="neutral" label={`${filteredOrders.length} total`} />
          </HStack>

          <HStack gap={2} vAlign="end" wrap="wrap">
            <Button
              variant={isAdvancedSearchOpen ? 'secondary' : 'ghost'}
              label={isAdvancedSearchOpen ? 'Simple Search' : 'Advanced Search'}
              icon={<Icon icon="funnel" />}
              onClick={() => setIsAdvancedSearchOpen((prev) => !prev)}
            />
            <TextInput
              type="search"
              label="Search Orders"
              placeholder="Filter by Order ID, customer, plan, or Account ID..."
              description="Partial text filters loaded orders; full 11-char Order ID (e.g. B0000000001) queries exact match."
              startIcon={<Icon icon="search" />}
              hasClear
              width={360}
              value={searchInput}
              onChange={(value) => {
                setSearchInput(value);
                if (value === '') {
                  setDebouncedSearch('');
                }
              }}
              onEnter={() => setDebouncedSearch(trimmedSearch)}
            />
          </HStack>
        </HStack>

        {isAdvancedSearchOpen && (
          <OrderAdvancedSearchPanel
            filters={advancedFilters}
            onChange={setAdvancedFilters}
            onSearch={(f) => void handleExecuteAdvancedSearch(f)}
            onReset={handleResetAdvancedSearch}
            isLoading={loading}
          />
        )}

        <ApiErrorBanner
          title="Orders lookup error"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />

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
                      : 'No confirmed orders have been placed yet. Confirm a service request to generate an Order ID.'
                  }
                  icon={<Icon icon="info" />}
                  actions={
                    hasAnyFilter ? (
                      <Button
                        variant="secondary"
                        label="Reset Filters"
                        onClick={() => {
                          const willTriggerEffectFetch =
                            statusFilter !== 'ALL' || exactServerCode !== undefined;
                          setStatusFilter('ALL');
                          setSearchInput('');
                          setDebouncedSearch('');
                          if (hasActiveAdvancedFilters) {
                            setAdvancedFilters(DEFAULT_ADVANCED_SEARCH_FILTERS);
                            setSearchExecutionId((c) => c + 1);
                            if (!willTriggerEffectFetch) {
                              void fetchOrders('ALL', undefined, false);
                            }
                          }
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

      {/* Upfront Payment Collection Dialog */}
      <Dialog
        isOpen={upfrontTarget !== null}
        onOpenChange={(open) => {
          if (!open && !upfrontBusy) setUpfrontTarget(null);
        }}
        purpose="form"
        width={500}
      >
        <Layout
          header={
            <DialogHeader
              title={upfrontTarget ? `Collect Upfront Payment · ${upfrontTarget.code}` : 'Collect Upfront Payment'}
              subtitle="Collect Security Deposit + Plan Rental + 12.24% Service Tax to unlock Technical site survey."
              onOpenChange={(open) => {
                if (!open && !upfrontBusy) setUpfrontTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {upfrontTarget && (
                <VStack gap={3}>
                  <ApiErrorBanner
                    title="Payment failed"
                    error={upfrontError}
                    onDismiss={() => setUpfrontError(null)}
                  />
                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer">{upfrontTarget.customerName}</MetadataListItem>
                    <MetadataListItem label="Plan">{upfrontTarget.planName} × {upfrontTarget.connectionCount}</MetadataListItem>
                    <MetadataListItem label="Security Deposit">{formatUsd(upfrontTarget.upfrontDepositAmount)}</MetadataListItem>
                    <MetadataListItem label="Plan Rental">{formatUsd(upfrontTarget.upfrontRentalAmount)}</MetadataListItem>
                    <MetadataListItem label="Service Tax (12.24%)">{formatUsd(upfrontTarget.upfrontTaxAmount)}</MetadataListItem>
                    <MetadataListItem label="Total Upfront Due">
                      <Text weight="semibold">{formatUsd(upfrontTarget.upfrontTotalAmount)}</Text>
                    </MetadataListItem>
                  </MetadataList>
                  <FormLayout>
                    <Selector
                      label="Payment Method"
                      value={upfrontMethod}
                      onChange={setUpfrontMethod}
                      options={[
                        { value: 'Cash', label: 'Cash' },
                        { value: 'BankTransfer', label: 'Bank Transfer' },
                        { value: 'Cheque', label: 'Cheque' },
                        { value: 'Card', label: 'Card' },
                      ]}
                    />
                    <TextInput
                      label="Receipt Reference"
                      value={upfrontReference}
                      onChange={setUpfrontReference}
                    />
                    <TextInput
                      label="Note (optional)"
                      value={upfrontNote}
                      onChange={setUpfrontNote}
                      placeholder="Retail outlet payment remarks..."
                    />
                  </FormLayout>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={upfrontBusy}
                  onClick={() => setUpfrontTarget(null)}
                />
                <Button
                  variant="primary"
                  label="Confirm Upfront Payment"
                  isLoading={upfrontBusy}
                  onClick={() => void handleConfirmUpfront()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <WorkflowReportsDialog
        orderCode={reportCode}
        isOpen={reportCode !== null}
        onClose={() => setReportCode(null)}
      />
    </Card>
  );
}
