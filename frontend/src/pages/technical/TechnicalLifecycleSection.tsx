/**
 * Technical subscriber connection lifecycle management section (suspend, reactivate, terminate, and 5-criteria filter).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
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
import {
  ApiErrorBanner,
  CopyableId,
  ServerTruncationBanner,
  ServiceTypeToken,
  StatusLabel,
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCollectionTotalCount } from '../../services/apiClient';
import {
  approveLifecycleRequest,
  getConnections,
  getLifecycleRequests,
  reactivateConnection,
  rejectLifecycleRequest,
  suspendConnection,
  terminateConnection,
} from '../../services/operationsApi';
import type {
  ConnectionLifecycleRequestView,
  ConnectionLifecycleView,
  LifecycleRequestAction,
  ServiceTypeCode,
} from '../../types/nexus';
import { LifecycleRequestsPanel } from '../shared/LifecycleRequestsPanel';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import { SubmitLifecycleRequestDialog } from '../shared/SubmitLifecycleRequestDialog';
import { extractErrorMessage, type TechnicalSectionProps } from './technicalTypes';

type ConnectionRow = ConnectionLifecycleView & Record<string, unknown>;

const LIFECYCLE_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All Lifecycle States' },
  { value: 'Active', label: 'Active Connections' },
  { value: 'TemporarilyInactive', label: 'Temporarily Inactive (Suspended)' },
  { value: 'PermanentlyInactive', label: 'Permanently Inactive (Terminated)' },
];

const SERVICE_TYPE_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Service Types' },
  { value: 'B', label: 'Broadband (B)' },
  { value: 'D', label: 'Dial-Up (D)' },
  { value: 'T', label: 'Landline (T)' },
];

export interface TechnicalLifecycleSectionProps extends TechnicalSectionProps {
  roleMode?: 'technical' | 'techlead';
}

export function TechnicalLifecycleSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
  hidePricing = false,
  roleMode = 'technical',
}: TechnicalLifecycleSectionProps): JSX.Element {
  const toast = useToast();
  const canExecuteDirect = roleMode === 'techlead';

  const [subView, setSubView] = useState<'connections' | 'requests'>('connections');
  const [localRefresh, setLocalRefresh] = useState(0);
  const [connections, setConnections] = useState<ConnectionLifecycleView[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ConnectionLifecycleRequestView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [serviceFilter, setServiceFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Inspection Drawer state
  const [inspectTarget, setInspectTarget] = useState<ConnectionLifecycleView | null>(null);
  const [reportOrderCode, setReportOrderCode] = useState<string | null>(null);

  // Technical Submit Request Modal state
  const [requestConn, setRequestConn] = useState<ConnectionLifecycleView | null>(null);
  const [requestAction, setRequestAction] = useState<LifecycleRequestAction | null>(null);

  // TechLead Inline Pending Request Review Dialog state
  const [inlineReviewTarget, setInlineReviewTarget] = useState<ConnectionLifecycleRequestView | null>(null);
  const [inlineReviewMode, setInlineReviewMode] = useState<'approve' | 'reject' | null>(null);
  const [inlineReviewNote, setInlineReviewNote] = useState('');
  const [inlineReviewSubmitting, setInlineReviewSubmitting] = useState(false);
  const [inlineReviewError, setInlineReviewError] = useState<string | null>(null);

  // Suspend Modal state
  const [suspendTarget, setSuspendTarget] = useState<ConnectionLifecycleView | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendSubmitting, setSuspendSubmitting] = useState(false);
  const [suspendError, setSuspendError] = useState<string | null>(null);

  // Reactivate Dialog state
  const [reactivateTarget, setReactivateTarget] = useState<ConnectionLifecycleView | null>(null);
  const [reactivateSubmitting, setReactivateSubmitting] = useState(false);
  const [reactivateError, setReactivateError] = useState<string | null>(null);

  // Terminate Modal state
  const [terminateTarget, setTerminateTarget] = useState<ConnectionLifecycleView | null>(null);
  const [terminateNote, setTerminateNote] = useState('');
  const [terminateSubmitting, setTerminateSubmitting] = useState(false);
  const [terminateError, setTerminateError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const lastLocalRefreshRef = useRef(localRefresh);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const trimmedSearch = searchInput.trim();
  const isQueryTooLong = trimmedSearch.length > 120;
  useEffect(() => {
    if (isQueryTooLong) return;
    const timer = window.setTimeout(() => setDebouncedSearch(trimmedSearch), 300);
    return () => window.clearTimeout(timer);
  }, [isQueryTooLong, trimmedSearch]);

  const fetchConnections = useCallback(
    async (
      params: { q: string; status: string; serviceType: string; fromDate: string; toDate: string; overdueOnly?: boolean },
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
        const [data, pendingData] = await Promise.all([
          getConnections({
            q: params.q.trim() || undefined,
            status: params.status === 'ALL' ? undefined : params.status,
            serviceType: params.serviceType === 'ALL' ? undefined : params.serviceType,
            fromDate: params.fromDate.trim() || undefined,
            toDate: params.toDate.trim() || undefined,
            overdueOnly: params.overdueOnly || undefined,
            pageSize: 500,
          }),
          getLifecycleRequests({ status: 'Pending' }).catch(() => [] as ConnectionLifecycleRequestView[]),
        ]);
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        const total = getCollectionTotalCount(data);
        setConnections(data);
        setPendingRequests(pendingData);
        setServerTotal(total);
        onCountChange(total ?? data.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load subscriber connections.'));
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
    const isSilent =
      hasLoadedOnceRef.current &&
      (refreshTrigger !== lastRefreshTriggerRef.current ||
        localRefresh !== lastLocalRefreshRef.current);
    lastRefreshTriggerRef.current = refreshTrigger;
    lastLocalRefreshRef.current = localRefresh;
    hasLoadedOnceRef.current = true;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled && isMountedRef.current) {
        return fetchConnections(
          { q: debouncedSearch, status: statusFilter, serviceType: serviceFilter, fromDate, toDate, overdueOnly },
          isSilent,
        );
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, fetchConnections, fromDate, localRefresh, overdueOnly, refreshTrigger, serviceFilter, statusFilter, toDate]);

  const pendingByConnId = useMemo(
    () => new Map(pendingRequests.map((req) => [req.connectionId, req])),
    [pendingRequests],
  );

  const inspectPending = inspectTarget ? pendingByConnId.get(inspectTarget.id) ?? null : null;

  const handleConfirmInlineReview = async () => {
    if (!inlineReviewTarget || !inlineReviewMode || inlineReviewSubmitting) return;
    setInlineReviewSubmitting(true);
    setInlineReviewError(null);
    try {
      if (inlineReviewMode === 'approve') {
        const updated = await approveLifecycleRequest(inlineReviewTarget.id, {
          note: inlineReviewNote.trim() || null,
        });
        if (!isMountedRef.current) return;
        toast({
          body: `Approved ${updated.action.toLowerCase()} request #${updated.id} for ${updated.accountId || `CONN-${updated.connectionId}`}.`,
        });
      } else {
        const updated = await rejectLifecycleRequest(inlineReviewTarget.id, {
          note: inlineReviewNote.trim() || null,
        });
        if (!isMountedRef.current) return;
        toast({ body: `Rejected ${updated.action.toLowerCase()} request #${updated.id}.` });
      }
      setInlineReviewTarget(null);
      setInlineReviewMode(null);
      setInlineReviewNote('');
      setLocalRefresh((v) => v + 1);
    } catch (err) {
      if (!isMountedRef.current) return;
      setInlineReviewError(extractErrorMessage(err, 'Failed to process lifecycle request.'));
    } finally {
      if (isMountedRef.current) setInlineReviewSubmitting(false);
    }
  };

  const filteredConnections = useMemo<ConnectionRow[]>(() => {
    return connections
      .filter((c) => serviceFilter === 'ALL' || c.type === serviceFilter)
      .map((c) => ({ ...c }));
  }, [connections, serviceFilter]);

  const pagination = useClientPagination(filteredConnections, {
    resetKey: `${statusFilter}::${serviceFilter}::${fromDate}::${toDate}::${overdueOnly}::${debouncedSearch}`,
  });

  // Action Handlers
  const handleOpenSuspend = (target: ConnectionLifecycleView) => {
    setSuspendTarget(target);
    setSuspendReason('');
    setSuspendError(null);
  };

  const handleConfirmSuspend = async () => {
    if (!suspendTarget || !suspendReason.trim() || suspendSubmitting) return;
    setSuspendSubmitting(true);
    setSuspendError(null);
    try {
      const updated = await suspendConnection(suspendTarget.accountId, {
        reason: suspendReason.trim(),
      });
      if (!isMountedRef.current) return;
      toast({ body: `Connection ${updated.accountId} suspended: ${updated.suspendReason}` });
      setSuspendTarget(null);
      void fetchConnections({ q: debouncedSearch, status: statusFilter, serviceType: serviceFilter, fromDate, toDate, overdueOnly }, true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setSuspendError(extractErrorMessage(err, 'Failed to suspend connection.'));
    } finally {
      if (isMountedRef.current) setSuspendSubmitting(false);
    }
  };

  const handleOpenReactivate = (target: ConnectionLifecycleView) => {
    setReactivateTarget(target);
    setReactivateError(null);
  };

  const handleConfirmReactivate = async () => {
    if (!reactivateTarget || reactivateSubmitting) return;
    setReactivateSubmitting(true);
    setReactivateError(null);
    try {
      const updated = await reactivateConnection(reactivateTarget.accountId);
      if (!isMountedRef.current) return;
      toast({ body: `Connection ${updated.accountId} reactivated successfully.` });
      setReactivateTarget(null);
      void fetchConnections({ q: debouncedSearch, status: statusFilter, serviceType: serviceFilter, fromDate, toDate, overdueOnly }, true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setReactivateError(extractErrorMessage(err, 'Failed to reactivate connection.'));
    } finally {
      if (isMountedRef.current) setReactivateSubmitting(false);
    }
  };

  const handleOpenTerminate = (target: ConnectionLifecycleView) => {
    setTerminateTarget(target);
    setTerminateNote('');
    setTerminateError(null);
  };

  const handleConfirmTerminate = async () => {
    if (!terminateTarget || terminateSubmitting) return;
    setTerminateSubmitting(true);
    setTerminateError(null);
    try {
      const updated = await terminateConnection(terminateTarget.accountId, {
        note: terminateNote.trim() || undefined,
      });
      if (!isMountedRef.current) return;
      const refundNotice =
        !hidePricing && updated.refundAmount !== null
          ? `Refund: ${formatUsd(updated.refundAmount)} (${updated.refundStatus})`
          : 'Terminated';
      toast({ body: `Connection ${updated.accountId} permanently terminated. ${refundNotice}` });
      setTerminateTarget(null);
      void fetchConnections({ q: debouncedSearch, status: statusFilter, serviceType: serviceFilter, fromDate, toDate, overdueOnly }, true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setTerminateError(extractErrorMessage(err, 'Failed to terminate connection.'));
    } finally {
      if (isMountedRef.current) setTerminateSubmitting(false);
    }
  };

  const columns: TableColumn<ConnectionRow>[] = [
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(245),
      renderCell: (row) => <CopyableId value={row.accountId} label="Account ID" />,
    },
    {
      key: 'orderId',
      header: 'Order Ref',
      width: pixel(110),
      renderCell: (row) => <Code>{`#${row.orderId}`}</Code>,
    },
    {
      key: 'customer',
      header: 'Customer',
      width: proportional(1.2, { minWidth: 120 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">{row.customerPhone}</Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Service',
      width: proportional(1.1, { minWidth: 120 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text type="body">{row.planName}</Text>
          <HStack gap={1} vAlign="center" wrap="wrap">
            <ServiceTypeToken type={row.type as ServiceTypeCode} />
            <Token size="sm" color="gray" label={`City ${row.cityCode}`} />
          </HStack>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(145),
      renderCell: (row) => {
        const pending = pendingByConnId.get(row.id);
        return (
          <VStack gap={0.5} hAlign="start">
            {row.status === 'Active' ? (
              <StatusLabel variant="success" label="Active" />
            ) : row.status === 'TemporarilyInactive' ? (
              <StatusLabel variant="warning" label="Suspended" />
            ) : (
              <StatusLabel variant="error" label="Terminated" />
            )}
            {pending && (
              <Token size="sm" color="orange" label={`Pending ${pending.action}`} />
            )}
            {row.isOverdue && (
              <Token
                size="sm"
                color="red"
                label={hidePricing ? 'Overdue' : `Overdue ${formatUsd(row.overdueAmount ?? 0)}`}
              />
            )}
          </VStack>
        );
      },
    },
    {
      key: 'auditReason',
      header: 'Details',
      width: proportional(1.2, { minWidth: 130 }),
      renderCell: (row) => {
        if (row.status === 'TemporarilyInactive') {
          return (
            <VStack gap={0.5}>
              <Text weight="medium">{row.suspendReason || 'Suspended'}</Text>
              {row.suspendedAt && (
                <Text type="supporting">
                  <Timestamp value={row.suspendedAt} format="relative" />
                </Text>
              )}
            </VStack>
          );
        }
        if (row.status === 'PermanentlyInactive') {
          const amount = row.refundAmount !== null && row.refundAmount !== undefined ? row.refundAmount : 0;
          return (
            <VStack gap={0.5}>
              <Text weight="semibold">
                {hidePricing
                  ? `Refund Status: ${row.refundStatus || 'None'}`
                  : `Refund: ${formatUsd(amount)} (${row.refundStatus || 'None'})`}
              </Text>
              {row.terminatedAt && (
                <Text type="supporting">
                  <Timestamp value={row.terminatedAt} format="date_time" />
                </Text>
              )}
            </VStack>
          );
        }
        return row.activatedAt ? (
          <Text type="supporting">
            Activated <Timestamp value={row.activatedAt} format="relative" />
          </Text>
        ) : (
          <Text type="supporting">—</Text>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(104),
      align: 'end',
      renderCell: (row) => (
        <Button
          size="sm"
          variant="secondary"
          label="View"
          onClick={() => setInspectTarget(row)}
        />
      ),
    },
  ];

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (serviceFilter !== 'ALL' ? 1 : 0) +
    (fromDate.trim() ? 1 : 0) +
    (toDate.trim() ? 1 : 0) +
    (overdueOnly ? 1 : 0);

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Connections workspace view"
            value={subView}
            onChange={(val) => setSubView(val === 'requests' ? 'requests' : 'connections')}
          >
            <SegmentedControlItem value="connections" label="Connections" />
            <SegmentedControlItem
              value="requests"
              label={
                pendingRequests.length > 0
                  ? `Requests (${pendingRequests.length})`
                  : 'Requests'
              }
            />
          </SegmentedControl>
        </HStack>

        {subView === 'requests' ? (
          <LifecycleRequestsPanel
            embedded
            roleMode={roleMode}
            refreshTrigger={refreshTrigger}
            onMutated={() => setLocalRefresh((v) => v + 1)}
          />
        ) : (
          <>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <TextInput
              type="search"
              label="Search connections"
              isLabelHidden
              placeholder="Search Account ID, Order Code, customer, city, phone..."
              startIcon={<Icon icon="search" />}
              hasClear
              width={320}
              value={searchInput}
              onChange={(value) => {
                setSearchInput(value);
                if (value === '') {
                  setDebouncedSearch('');
                }
              }}
              status={
                isQueryTooLong
                  ? { type: 'error', message: 'Search text must be 120 characters or fewer.' }
                  : undefined
              }
            />
            <Button
              variant={overdueOnly ? 'primary' : 'secondary'}
              label="Overdue Only"
              onClick={() => setOverdueOnly((v) => !v)}
            />
            <Button
              variant={showFilters ? 'primary' : 'secondary'}
              icon={<Icon icon="funnel" />}
              label={activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
              onClick={() => setShowFilters((v) => !v)}
            />
          </HStack>
          <HStack gap={2} vAlign="center">
            {(searchInput || activeFilterCount > 0) && (
              <Button
                size="sm"
                variant="secondary"
                label="Reset Filters"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setStatusFilter('ALL');
                  setServiceFilter('ALL');
                  setFromDate('');
                  setToDate('');
                  setOverdueOnly(false);
                }}
              />
            )}
          </HStack>
        </HStack>

        {showFilters && (
          <Card padding={4} variant="muted">
            <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
              <Selector
                label="Filter by Status"
                options={LIFECYCLE_STATUS_OPTIONS}
                value={statusFilter}
                onChange={setStatusFilter}
              />
              <Selector
                label="Service Type"
                options={SERVICE_TYPE_FILTER_OPTIONS}
                value={serviceFilter}
                onChange={setServiceFilter}
              />
              <TextInput
                label="Activated From"
                placeholder="YYYY-MM-DD"
                value={fromDate}
                onChange={setFromDate}
              />
              <TextInput
                label="Activated To"
                placeholder="YYYY-MM-DD"
                value={toDate}
                onChange={setToDate}
              />
            </Grid>
          </Card>
        )}

        <ApiErrorBanner
          title="Failed to load connections"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />
        <ServerTruncationBanner shown={connections.length} total={serverTotal} entityLabel="connections" />

        {loading ? (
          <Center padding={8}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading subscriber connections..." />
              <Text type="supporting">Fetching lifecycle records...</Text>
            </VStack>
          </Center>
        ) : filteredConnections.length === 0 ? (
          <EmptyState
            title={overdueOnly ? 'No overdue connections' : 'No connections found'}
            icon={<Icon icon="info" />}
            actions={
              searchInput || activeFilterCount > 0 ? (
                <Button
                  variant="secondary"
                  label="Reset Filters"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    setStatusFilter('ALL');
                    setServiceFilter('ALL');
                    setFromDate('');
                    setToDate('');
                    setOverdueOnly(false);
                  }}
                />
              ) : undefined
            }
          />
        ) : (
          <VStack gap={3}>
            <Table<ConnectionRow>
              aria-label="Subscriber Connection Lifecycle Registry"
              density="compact"
              dividers="rows"
              hasHover
              idKey="accountId"
              data={pagination.paginatedItems}
              columns={columns}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Technical connections pagination"
            />
          </VStack>
        )}
          </>
        )}
      </VStack>

      {/* Connection Inspection Drawer */}
      <Drawer
        isOpen={Boolean(inspectTarget)}
        onOpenChange={(open) => {
          if (!open) setInspectTarget(null);
        }}
        purpose="info"
        label={inspectTarget ? `Connection ${inspectTarget.accountId}` : 'Connection Details'}
        width={520}
      >
        <Layout
          header={
            <DrawerHeader
              title={inspectTarget ? inspectTarget.accountId : 'Connection Details'}
              subtitle={inspectTarget ? inspectTarget.customerName : undefined}
              endContent={
                inspectTarget ? (
                  inspectTarget.status === 'Active' ? (
                    <StatusLabel variant="success" label="Active" />
                  ) : inspectTarget.status === 'TemporarilyInactive' ? (
                    <StatusLabel variant="warning" label="Suspended" />
                  ) : (
                    <StatusLabel variant="error" label="Terminated" />
                  )
                ) : undefined
              }
              onOpenChange={(open) => {
                if (!open) setInspectTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {inspectTarget && (
                <VStack gap={4}>
                  {inspectPending && (
                    <Banner
                      status="warning"
                      container="card"
                      collapsible={false}
                      title={`Pending ${inspectPending.action} Request #${inspectPending.id}`}
                      description={`Requested by ${inspectPending.requestedByName || 'Staff'}${inspectPending.requestedByRole ? ` (${inspectPending.requestedByRole})` : ''}${inspectPending.reason ? ` — "${inspectPending.reason}"` : ''}.`}
                    />
                  )}

                  {inspectTarget.isOverdue && (
                    <Banner
                      status="error"
                      container="card"
                      collapsible={false}
                      title="Account Overdue"
                      description={
                        hidePricing
                          ? 'This subscriber connection has past-due unpaid invoices.'
                          : `Past-due balance: ${formatUsd(inspectTarget.overdueAmount ?? 0)}.`
                      }
                    />
                  )}

                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                    <Heading level={4}>Connection Summary</Heading>
                    <Button
                      size="sm"
                      variant="secondary"
                      label="View Order Reports"
                      onClick={() => {
                        const code = `${inspectTarget.type}${String(inspectTarget.orderId).padStart(10, '0')}`;
                        setInspectTarget(null);
                        setReportOrderCode(code);
                      }}
                    />
                  </HStack>

                  <MetadataList columns={2}>
                    <MetadataListItem label="Account ID">
                      <CopyableId value={inspectTarget.accountId} label="Account ID" />
                    </MetadataListItem>
                    <MetadataListItem label="Order Reference">
                      <Code>{`#${inspectTarget.orderId}`}</Code>
                    </MetadataListItem>
                    <MetadataListItem label="Customer">
                      {inspectTarget.customerName}
                    </MetadataListItem>
                    <MetadataListItem label="Phone">
                      {inspectTarget.customerPhone}
                    </MetadataListItem>
                    <MetadataListItem label="Service Plan">
                      {inspectTarget.planName}
                    </MetadataListItem>
                    <MetadataListItem label="Service Type">
                      <ServiceTypeToken type={inspectTarget.type as ServiceTypeCode} />
                    </MetadataListItem>
                    <MetadataListItem label="City">
                      {`City ${inspectTarget.cityCode}`}
                    </MetadataListItem>
                    <MetadataListItem label="Activated At">
                      {inspectTarget.activatedAt ? (
                        <Timestamp value={inspectTarget.activatedAt} format="date_time" />
                      ) : (
                        '—'
                      )}
                    </MetadataListItem>
                    {!hidePricing && (
                      <MetadataListItem label="Held Deposit">
                        {formatUsd(inspectTarget.deposit?.balance ?? 0)}
                      </MetadataListItem>
                    )}
                    {inspectTarget.status === 'TemporarilyInactive' && (
                      <>
                        <MetadataListItem label="Suspend Reason">
                          {inspectTarget.suspendReason || '—'}
                        </MetadataListItem>
                        <MetadataListItem label="Suspended At">
                          {inspectTarget.suspendedAt ? (
                            <Timestamp value={inspectTarget.suspendedAt} format="date_time" />
                          ) : (
                            '—'
                          )}
                        </MetadataListItem>
                      </>
                    )}
                    {inspectTarget.status === 'PermanentlyInactive' && (
                      <>
                        <MetadataListItem label="Terminated At">
                          {inspectTarget.terminatedAt ? (
                            <Timestamp value={inspectTarget.terminatedAt} format="date_time" />
                          ) : (
                            '—'
                          )}
                        </MetadataListItem>
                        <MetadataListItem label="Deposit Refund">
                          {hidePricing
                            ? `Status: ${inspectTarget.refundStatus || 'None'}`
                            : `${formatUsd(inspectTarget.refundAmount ?? 0)} (${inspectTarget.refundStatus || 'None'})`}
                        </MetadataListItem>
                      </>
                    )}
                  </MetadataList>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={2} vAlign="center">
                  {canExecuteDirect && inspectPending && (
                    <>
                      <Button
                        variant="destructive"
                        label="Reject Request"
                        onClick={() => {
                          const req = inspectPending;
                          setInspectTarget(null);
                          setInlineReviewError(null);
                          setInlineReviewNote('');
                          setInlineReviewMode('reject');
                          setInlineReviewTarget(req);
                        }}
                      />
                      <Button
                        variant="primary"
                        label={`Approve ${inspectPending.action}`}
                        onClick={() => {
                          const req = inspectPending;
                          setInspectTarget(null);
                          setInlineReviewError(null);
                          setInlineReviewNote('');
                          setInlineReviewMode('approve');
                          setInlineReviewTarget(req);
                        }}
                      />
                    </>
                  )}
                  {canExecuteDirect && !inspectPending && inspectTarget?.status === 'Active' && (
                    <>
                      <Button
                        variant="secondary"
                        label="Suspend"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          handleOpenSuspend(target);
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Terminate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          handleOpenTerminate(target);
                        }}
                      />
                    </>
                  )}
                  {canExecuteDirect && !inspectPending && inspectTarget?.status === 'TemporarilyInactive' && (
                    <>
                      <Button
                        variant="primary"
                        label="Reactivate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          handleOpenReactivate(target);
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Terminate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          handleOpenTerminate(target);
                        }}
                      />
                    </>
                  )}
                  {!canExecuteDirect && !inspectPending && inspectTarget?.status === 'Active' && (
                    <>
                      <Button
                        variant="secondary"
                        label="Request Suspend"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          setRequestConn(target);
                          setRequestAction('Suspend');
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Request Terminate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          setRequestConn(target);
                          setRequestAction('Terminate');
                        }}
                      />
                    </>
                  )}
                  {!canExecuteDirect && !inspectPending && inspectTarget?.status === 'TemporarilyInactive' && (
                    <>
                      <Button
                        variant="primary"
                        label="Request Reactivate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          setRequestConn(target);
                          setRequestAction('Reactivate');
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Request Terminate"
                        onClick={() => {
                          const target = inspectTarget;
                          setInspectTarget(null);
                          setRequestConn(target);
                          setRequestAction('Terminate');
                        }}
                      />
                    </>
                  )}
                </HStack>
                <Button
                  variant="secondary"
                  label="Close"
                  onClick={() => setInspectTarget(null)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      {/* Order Workflow & Reports Drawer */}
      <OrderWorkflowDrawer
        orderCode={reportOrderCode}
        hidePricing={hidePricing}
        onClose={() => setReportOrderCode(null)}
      />

      {/* Technical Submit Lifecycle Request Dialog */}
      {!canExecuteDirect && (
        <SubmitLifecycleRequestDialog
          connection={requestConn}
          action={requestAction}
          onClose={() => {
            setRequestConn(null);
            setRequestAction(null);
          }}
          onSubmitted={() => setLocalRefresh((v) => v + 1)}
        />
      )}

      {/* TechLead Inline Pending Request Review Dialog */}
      {canExecuteDirect && (
        <Dialog
          isOpen={Boolean(inlineReviewTarget && inlineReviewMode)}
          onOpenChange={(open) => {
            if (!open && !inlineReviewSubmitting) {
              setInlineReviewTarget(null);
              setInlineReviewMode(null);
              setInlineReviewError(null);
            }
          }}
          purpose="form"
          width={480}
        >
          <Layout
            header={
              <DialogHeader
                title={
                  inlineReviewTarget && inlineReviewMode
                    ? `${inlineReviewMode === 'approve' ? 'Approve' : 'Reject'} ${inlineReviewTarget.action} #${inlineReviewTarget.id}`
                    : 'Review Request'
                }
                subtitle={
                  inlineReviewMode === 'approve'
                    ? 'Applies this connection status transition immediately.'
                    : 'Leaves connection status unchanged.'
                }
                onOpenChange={(open) => {
                  if (!open && !inlineReviewSubmitting) {
                    setInlineReviewTarget(null);
                    setInlineReviewMode(null);
                    setInlineReviewError(null);
                  }
                }}
              />
            }
            content={
              <LayoutContent>
                {inlineReviewTarget && inlineReviewMode && (
                  <VStack gap={4}>
                    <ApiErrorBanner
                      title="Review action failed"
                      error={inlineReviewError}
                      onDismiss={() => setInlineReviewError(null)}
                    />
                    <MetadataList columns={2}>
                      <MetadataListItem label="Account ID">
                        {inlineReviewTarget.accountId || `CONN-${inlineReviewTarget.connectionId}`}
                      </MetadataListItem>
                      <MetadataListItem label="Customer">
                        {inlineReviewTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Requested By">
                        {inlineReviewTarget.requestedByName || 'Staff'}
                      </MetadataListItem>
                      <MetadataListItem label="Request Reason">
                        {inlineReviewTarget.reason || '—'}
                      </MetadataListItem>
                    </MetadataList>
                    <TextArea
                      label="Review Note"
                      placeholder="Optional audit note..."
                      value={inlineReviewNote}
                      onChange={setInlineReviewNote}
                      rows={3}
                      maxLength={500}
                      isOptional
                      width="100%"
                    />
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
                    isDisabled={inlineReviewSubmitting}
                    onClick={() => {
                      setInlineReviewTarget(null);
                      setInlineReviewMode(null);
                      setInlineReviewError(null);
                    }}
                  />
                  <Button
                    variant={
                      inlineReviewMode === 'reject' || inlineReviewTarget?.action === 'Terminate'
                        ? 'destructive'
                        : 'primary'
                    }
                    label={inlineReviewMode === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
                    isLoading={inlineReviewSubmitting}
                    isDisabled={inlineReviewSubmitting}
                    onClick={() => void handleConfirmInlineReview()}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Dialog>
      )}

      {/* Suspend Connection Modal */}
      <Dialog
        isOpen={Boolean(suspendTarget)}
        onOpenChange={(open) => {
          if (!open && !suspendSubmitting) {
            setSuspendTarget(null);
            setSuspendError(null);
          }
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={suspendTarget ? `Suspend Connection · ${suspendTarget.accountId}` : 'Suspend Connection'}
              subtitle="Temporarily place subscriber line on inactive hold."
              onOpenChange={(open) => {
                if (!open && !suspendSubmitting) {
                  setSuspendTarget(null);
                  setSuspendError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              {suspendTarget && (
                <VStack gap={4}>
                  <Banner
                    status="warning"
                    container="card"
                    collapsible={false}
                    title="Temporary Service Suspension"
                    description="Suspending this connection immediately disconnects service access. The connection will transition to Temporarily Inactive state."
                  />

                  <Card padding={4} variant="muted">
                    <MetadataList columns={2}>
                      <MetadataListItem label="Account ID">
                        <Code>{suspendTarget.accountId}</Code>
                      </MetadataListItem>
                      <MetadataListItem label="Customer">
                        {suspendTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Plan">
                        {suspendTarget.planName}
                      </MetadataListItem>
                      <MetadataListItem label="Service Type">
                        <ServiceTypeToken type={suspendTarget.type as ServiceTypeCode} />
                      </MetadataListItem>
                    </MetadataList>
                  </Card>

                  <ApiErrorBanner
                    title="Suspension failed"
                    error={suspendError}
                    onDismiss={() => setSuspendError(null)}
                  />

                  <TextInput
                    label="Suspension Reason (Required)"
                    placeholder="Enter explicit reason (e.g. Non-payment hold, Seasonal customer request)..."
                    value={suspendReason}
                    onChange={setSuspendReason}
                    isRequired
                    status={
                      suspendReason && !suspendReason.trim()
                        ? { type: 'error', message: 'Reason cannot be blank.' }
                        : undefined
                    }
                  />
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
                  isDisabled={suspendSubmitting}
                  onClick={() => {
                    setSuspendTarget(null);
                    setSuspendError(null);
                  }}
                />
                <Button
                  variant="primary"
                  label="Confirm Suspension"
                  isLoading={suspendSubmitting}
                  isDisabled={!suspendReason.trim() || suspendSubmitting}
                  onClick={() => void handleConfirmSuspend()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Reactivate Connection Dialog */}
      <Dialog
        isOpen={Boolean(reactivateTarget)}
        onOpenChange={(open) => {
          if (!open && !reactivateSubmitting) {
            setReactivateTarget(null);
            setReactivateError(null);
          }
        }}
        purpose="form"
        width={460}
      >
        <Layout
          header={
            <DialogHeader
              title={reactivateTarget ? `Reactivate Connection · ${reactivateTarget.accountId}` : 'Reactivate Connection'}
              subtitle="Restore line connectivity to Active state."
              onOpenChange={(open) => {
                if (!open && !reactivateSubmitting) {
                  setReactivateTarget(null);
                  setReactivateError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              {reactivateTarget && (
                <VStack gap={4}>
                  <Text>
                    Are you sure you want to restore this subscriber connection to <Text weight="semibold">Active</Text> status? The previous suspension reason will be cleared and network service will be restored immediately.
                  </Text>

                  <Card padding={4} variant="muted">
                    <MetadataList columns={2}>
                      <MetadataListItem label="Account ID">
                        <Code>{reactivateTarget.accountId}</Code>
                      </MetadataListItem>
                      <MetadataListItem label="Customer">
                        {reactivateTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Previous Reason">
                        {reactivateTarget.suspendReason || 'None'}
                      </MetadataListItem>
                      <MetadataListItem label="Suspended At">
                        {reactivateTarget.suspendedAt ? (
                          <Timestamp value={reactivateTarget.suspendedAt} format="date_time" />
                        ) : '—'}
                      </MetadataListItem>
                    </MetadataList>
                  </Card>

                  <ApiErrorBanner
                    title="Reactivation failed"
                    error={reactivateError}
                    onDismiss={() => setReactivateError(null)}
                  />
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
                  isDisabled={reactivateSubmitting}
                  onClick={() => {
                    setReactivateTarget(null);
                    setReactivateError(null);
                  }}
                />
                <Button
                  variant="primary"
                  label="Confirm Reactivation"
                  isLoading={reactivateSubmitting}
                  isDisabled={reactivateSubmitting}
                  onClick={() => void handleConfirmReactivate()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Terminate Connection Modal */}
      <Dialog
        isOpen={Boolean(terminateTarget)}
        onOpenChange={(open) => {
          if (!open && !terminateSubmitting) {
            setTerminateTarget(null);
            setTerminateError(null);
          }
        }}
        purpose="form"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={terminateTarget ? `Terminate Connection · ${terminateTarget.accountId}` : 'Terminate Connection'}
              subtitle="Permanently close the line. Billing handles deposit disbursement separately."
              onOpenChange={(open) => {
                if (!open && !terminateSubmitting) {
                  setTerminateTarget(null);
                  setTerminateError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              {terminateTarget && (
                <VStack gap={4}>
                  <Banner
                    status="error"
                    container="card"
                    collapsible={false}
                    title="Irreversible Action"
                    description="Terminating permanently closes the subscriber line. Only verified held deposit becomes refundable. Billing records the actual disbursement; service debt and equipment charges remain separate."
                  />

                  <Card padding={4} variant="muted">
                    <VStack gap={3}>
                      <Heading level={4}>Security Deposit Refund Breakdown</Heading>
                      <MetadataList columns={2}>
                        <MetadataListItem label="Connection Type">
                          <ServiceTypeToken type={terminateTarget.type as ServiceTypeCode} />
                        </MetadataListItem>
                        <MetadataListItem label={hidePricing ? 'Deposit Settlement' : 'Verified Held Deposit'}>
                          <Text weight="semibold">
                            {hidePricing
                              ? 'Billing Handles Separately'
                              : formatUsd(terminateTarget.deposit?.balance ?? 0)}
                          </Text>
                        </MetadataListItem>
                        <MetadataListItem label="Unpaid Invoice Dues">
                          <Text color="secondary">Billed separately</Text>
                        </MetadataListItem>
                        <MetadataListItem label="Unsettled Damage Fees">
                          <Text color="secondary">Billed separately</Text>
                        </MetadataListItem>
                      </MetadataList>
                      <Divider />
                      <HStack hAlign="between" vAlign="center" wrap="wrap">
                        <Text type="supporting">Held deposit = verified collected − already refunded. Billing handles disbursement after closure.</Text>
                        <Token size="sm" color="orange" label="Billing Disburses Separately" />
                      </HStack>
                    </VStack>
                  </Card>

                  <ApiErrorBanner
                    title="Termination failed"
                    error={terminateError}
                    onDismiss={() => setTerminateError(null)}
                  />

                  <TextInput
                    label="Termination Audit Note (Optional)"
                    placeholder="e.g. Subscriber requested account closure, permanent relocation abroad..."
                    value={terminateNote}
                    onChange={setTerminateNote}
                  />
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
                  isDisabled={terminateSubmitting}
                  onClick={() => {
                    setTerminateTarget(null);
                    setTerminateError(null);
                  }}
                />
                <Button
                  variant="destructive"
                  label="Terminate Connection"
                  isLoading={terminateSubmitting}
                  isDisabled={terminateSubmitting}
                  onClick={() => void handleConfirmTerminate()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </Card>
  );
}
