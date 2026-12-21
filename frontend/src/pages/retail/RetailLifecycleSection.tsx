/**
 * Retail read-only connection lifecycle tracker and termination refund inspection section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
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
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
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
import { SECURITY_DEPOSIT_USD } from '../../data/tariffs';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCollectionTotalCount } from '../../services/apiClient';
import { getConnections, getLifecycleRequests } from '../../services/operationsApi';
import type {
  ConnectionLifecycleRequestView,
  ConnectionLifecycleView,
  LifecycleRequestAction,
  ServiceTypeCode,
} from '../../types/nexus';
import { LifecycleRequestsPanel } from '../shared/LifecycleRequestsPanel';
import { SubmitLifecycleRequestDialog } from '../shared/SubmitLifecycleRequestDialog';
import type { RetailSectionProps } from './retailTypes';

type ConnectionRow = ConnectionLifecycleView & Record<string, unknown>;

const STATUS_FILTER_ITEMS = [
  { value: 'ALL', label: 'All Lifecycle States' },
  { value: 'Active', label: 'Active Connections' },
  { value: 'TemporarilyInactive', label: 'Temporarily Inactive (Suspended)' },
  { value: 'PermanentlyInactive', label: 'Permanently Inactive (Terminated)' },
];

const SERVICE_TYPE_FILTER_ITEMS = [
  { value: 'ALL', label: 'All Service Types' },
  { value: 'B', label: 'Broadband (B)' },
  { value: 'D', label: 'Dial-Up (D)' },
  { value: 'T', label: 'Landline (T)' },
];

export function RetailLifecycleSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: RetailSectionProps): JSX.Element {
  const [subView, setSubView] = useState<'connections' | 'requests'>('connections');
  const [localRefresh, setLocalRefresh] = useState(0);
  const [connections, setConnections] = useState<ConnectionLifecycleView[]>([]);
  const [pendingRequests, setPendingRequests] = useState<ConnectionLifecycleRequestView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [serviceFilter, setServiceFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Timeline inspection drawer
  const [timelineTarget, setTimelineTarget] = useState<ConnectionLifecycleView | null>(null);

  // Submit lifecycle request modal
  const [requestConn, setRequestConn] = useState<ConnectionLifecycleView | null>(null);
  const [requestAction, setRequestAction] = useState<LifecycleRequestAction | null>(null);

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
      params: { q: string; status: string; serviceType: string; fromDate: string; toDate: string },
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
        const msg = err instanceof Error ? err.message : 'Failed to load connections.';
        setLoadError(msg);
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
          { q: debouncedSearch, status: statusFilter, serviceType: serviceFilter, fromDate, toDate },
          isSilent,
        );
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, fetchConnections, fromDate, localRefresh, refreshTrigger, serviceFilter, statusFilter, toDate]);

  const pendingByConnId = useMemo(
    () => new Map(pendingRequests.map((req) => [req.connectionId, req])),
    [pendingRequests],
  );

  const timelinePending = timelineTarget ? pendingByConnId.get(timelineTarget.id) ?? null : null;

  const filteredConnections = useMemo<ConnectionRow[]>(() => {
    return connections
      .filter((c) => serviceFilter === 'ALL' || c.type === serviceFilter)
      .map((c) => ({ ...c }));
  }, [connections, serviceFilter]);

  const pagination = useClientPagination(filteredConnections, {
    resetKey: `${statusFilter}::${serviceFilter}::${fromDate}::${toDate}::${debouncedSearch}`,
  });

  const columns: TableColumn<ConnectionRow>[] = [
    {
      key: 'accountId',
      header: 'Account / Order',
      width: pixel(215),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          <CopyableId value={row.accountId} label="Account ID" />
          <Text type="supporting" size="sm">{`Order #${row.orderId}`}</Text>
        </VStack>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      width: proportional(1.1, { minWidth: 135 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">{row.customerPhone}</Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Plan & City',
      width: proportional(1.2, { minWidth: 150 }),
      renderCell: (row) => (
        <VStack gap={1}>
          <Text type="body">{row.planName}</Text>
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <ServiceTypeToken type={row.type as ServiceTypeCode} />
            <Token size="sm" color="gray" label={`City ${row.cityCode}`} />
          </HStack>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(135),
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
          </VStack>
        );
      },
    },
    {
      key: 'reason',
      header: 'Details',
      width: proportional(1.5, { minWidth: 170 }),
      renderCell: (row) => {
        if (row.status === 'TemporarilyInactive') {
          return (
            <VStack gap={0.5}>
              <Text weight="medium">{row.suspendReason || 'Suspension recorded'}</Text>
              {row.suspendedAt && (
                <Text type="supporting">
                  Suspended <Timestamp value={row.suspendedAt} format="relative" />
                </Text>
              )}
            </VStack>
          );
        }
        if (row.status === 'PermanentlyInactive') {
          return (
            <VStack gap={0.5}>
              <Text type="supporting">Terminated subscription</Text>
              {row.terminatedAt && (
                <Text type="supporting">
                  Terminated <Timestamp value={row.terminatedAt} format="date_time" />
                </Text>
              )}
            </VStack>
          );
        }
        return (
          <VStack gap={0.5}>
            <Text type="supporting">Normal service operation</Text>
            {row.activatedAt && (
              <Text type="supporting">
                Activated <Timestamp value={row.activatedAt} format="relative" />
              </Text>
            )}
          </VStack>
        );
      },
    },
    {
      key: 'refund',
      header: 'Refund',
      width: pixel(120),
      renderCell: (row) => {
        if (row.status === 'PermanentlyInactive') {
          const amount = row.refundAmount !== null && row.refundAmount !== undefined ? row.refundAmount : 0;
          return (
            <VStack gap={0.5} hAlign="start">
              <Text weight="semibold" hasTabularNumbers>
                {formatUsd(amount)}
              </Text>
              <Token
                size="sm"
                color={row.refundStatus === 'Pending' ? 'orange' : row.refundStatus === 'None' ? 'gray' : 'green'}
                label={row.refundStatus || 'None'}
              />
            </VStack>
          );
        }
        return <Text type="supporting">—</Text>;
      },
    },
    {
      key: 'timelineAction',
      header: 'Actions',
      width: pixel(104),
      align: 'end',
      renderCell: (row) => (
        <Button
          size="sm"
          variant="secondary"
          label="View"
          onClick={() => setTimelineTarget(row)}
        />
      ),
    },
  ];

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (serviceFilter !== 'ALL' ? 1 : 0) +
    (fromDate.trim() ? 1 : 0) +
    (toDate.trim() ? 1 : 0);

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Retail connections view"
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
            roleMode="retail"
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
              placeholder="Search account, order, customer..."
              startIcon={<Icon icon="search" />}
              hasClear
              width={290}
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
              variant={showFilters ? 'primary' : 'secondary'}
              icon={<Icon icon="funnel" />}
              label={activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}
              onClick={() => setShowFilters((v) => !v)}
            />
          </HStack>
          {(searchInput || activeFilterCount > 0) && (
            <Button
              size="sm"
              variant="ghost"
              label="Reset filters"
              onClick={() => {
                setSearchInput('');
                setDebouncedSearch('');
                setStatusFilter('ALL');
                setServiceFilter('ALL');
                setFromDate('');
                setToDate('');
              }}
            />
          )}
        </HStack>

        {showFilters && (
          <Card padding={4} variant="muted">
            <Grid columns={{ minWidth: 160, max: 4 }} gap={3}>
              <Selector
                label="Lifecycle Status"
                options={STATUS_FILTER_ITEMS}
                value={statusFilter}
                onChange={setStatusFilter}
              />
              <Selector
                label="Service Type"
                options={SERVICE_TYPE_FILTER_ITEMS}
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
              <Spinner size="lg" label="Loading connections..." />
              <Text type="supporting">Fetching subscriber records...</Text>
            </VStack>
          </Center>
        ) : filteredConnections.length === 0 ? (
          <EmptyState
            title="No connections found"
            description={
              searchInput || statusFilter !== 'ALL' || serviceFilter !== 'ALL'
                ? 'No connections match your active search filters.'
                : 'No subscriber connections are registered.'
            }
            icon={<Icon icon="info" />}
          />
        ) : (
          <VStack gap={3}>
            <Table<ConnectionRow>
              aria-label="Retail Subscriber Connections Tracker"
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
              label="Retail connections pagination"
            />
          </VStack>
        )}
          </>
        )}
      </VStack>

      {/* Retail Timeline Overview Drawer */}
      <Drawer
        isOpen={Boolean(timelineTarget)}
        onOpenChange={(open) => {
          if (!open) setTimelineTarget(null);
        }}
        purpose="info"
        label={timelineTarget ? `Timeline · ${timelineTarget.accountId}` : 'Connection Timeline'}
        width={540}
      >
        <Layout
          header={
            <DrawerHeader
              title={timelineTarget ? `Lifecycle · ${timelineTarget.accountId}` : 'Connection Timeline'}
              subtitle={timelineTarget ? `${timelineTarget.customerName} · ${timelineTarget.planName}` : undefined}
              endContent={
                timelineTarget ? (
                  timelineTarget.status === 'Active' ? (
                    <StatusLabel variant="success" label="Active" />
                  ) : timelineTarget.status === 'TemporarilyInactive' ? (
                    <StatusLabel variant="warning" label="Suspended" />
                  ) : (
                    <StatusLabel variant="error" label="Terminated" />
                  )
                ) : undefined
              }
              onOpenChange={(open) => {
                if (!open) setTimelineTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {timelineTarget && (
                <VStack gap={5}>
                  {timelinePending && (
                    <Banner
                      status="warning"
                      container="card"
                      collapsible={false}
                      title={`Pending ${timelinePending.action} Request #${timelinePending.id}`}
                      description={`Awaiting Tech Lead / Admin approval. Requested by ${timelinePending.requestedByName || 'Staff'}${timelinePending.reason ? ` — "${timelinePending.reason}"` : ''}.`}
                    />
                  )}

                  {/* Stepper Timeline Overview */}
                  <Card padding={4} variant="muted">
                    <Stepper
                      activeStep={
                        timelineTarget.status === 'Active'
                          ? 1
                          : timelineTarget.status === 'TemporarilyInactive'
                            ? 2
                            : 3
                      }
                      density="compact"
                      label="Connection lifecycle milestones"
                    >
                      <Step
                        step={0}
                        label="Provisioned"
                        description={
                          timelineTarget.activatedAt
                            ? new Date(timelineTarget.activatedAt).toLocaleDateString()
                            : 'Activated'
                        }
                      />
                      <Step
                        step={1}
                        label="Active Service"
                        description="Operational line"
                      />
                      {timelineTarget.status === 'TemporarilyInactive' && (
                        <Step
                          step={2}
                          label="Suspended"
                          status="warning"
                          description={timelineTarget.suspendReason || 'Suspension hold'}
                        />
                      )}
                      {timelineTarget.status === 'PermanentlyInactive' && (
                        <Step
                          step={2}
                          label="Terminated"
                          status="error"
                          description="Permanent decommission"
                        />
                      )}
                    </Stepper>
                  </Card>

                  {/* Metadata Summary */}
                  <MetadataList columns={2} title={<Heading level={4}>Subscription Summary</Heading>}>
                    <MetadataListItem label="Account ID">
                      <CopyableId value={timelineTarget.accountId} label="Account ID" />
                    </MetadataListItem>
                    <MetadataListItem label="Order Reference">
                      <Code>{`#${timelineTarget.orderId}`}</Code>
                    </MetadataListItem>
                    <MetadataListItem label="Customer Name">
                      {timelineTarget.customerName}
                    </MetadataListItem>
                    <MetadataListItem label="Customer Phone">
                      {timelineTarget.customerPhone}
                    </MetadataListItem>
                    <MetadataListItem label="Service Plan">
                      {timelineTarget.planName}
                    </MetadataListItem>
                    <MetadataListItem label="Service Type">
                      <ServiceTypeToken type={timelineTarget.type as ServiceTypeCode} />
                    </MetadataListItem>
                    <MetadataListItem label="Territory City">
                      {`City ${timelineTarget.cityCode}`}
                    </MetadataListItem>
                    <MetadataListItem label="Activated At">
                      {timelineTarget.activatedAt ? (
                        <Timestamp value={timelineTarget.activatedAt} format="date_time" />
                      ) : '—'}
                    </MetadataListItem>
                  </MetadataList>

                  {/* Suspension or Termination Details Card */}
                  {timelineTarget.status === 'TemporarilyInactive' && (
                    <Card padding={4} variant="muted">
                      <VStack gap={2}>
                        <HStack gap={2} vAlign="center">
                          <StatusLabel variant="warning" label="Currently Suspended" />
                          {timelineTarget.suspendedAt && (
                            <Text type="supporting">
                              since <Timestamp value={timelineTarget.suspendedAt} format="date_time" />
                            </Text>
                          )}
                        </HStack>
                        <Text weight="medium">
                          {`Reason: ${timelineTarget.suspendReason || 'No reason specified'}`}
                        </Text>
                        <Text type="supporting">
                          Retail Note: Line reactivations require technical dispatch or authorization.
                        </Text>
                      </VStack>
                    </Card>
                  )}

                  {timelineTarget.status === 'PermanentlyInactive' && (
                    <Card padding={4} variant="muted">
                      <VStack gap={3}>
                        <HStack hAlign="between" vAlign="center" wrap="wrap">
                          <Heading level={4}>Deposit Settlement & Termination</Heading>
                          <Token
                            size="sm"
                            color={timelineTarget.refundStatus === 'Pending' ? 'orange' : 'gray'}
                            label={`Refund: ${timelineTarget.refundStatus || 'None'}`}
                          />
                        </HStack>
                        <MetadataList columns={2}>
                          <MetadataListItem label="Terminated At">
                            {timelineTarget.terminatedAt ? (
                              <Timestamp value={timelineTarget.terminatedAt} format="date_time" />
                            ) : '—'}
                          </MetadataListItem>
                          <MetadataListItem label="Base Security Deposit">
                            {formatUsd(
                              SECURITY_DEPOSIT_USD[timelineTarget.type as ServiceTypeCode] ?? 0,
                            )}
                          </MetadataListItem>
                          <MetadataListItem label="Deposit Refund Amount">
                            <Text weight="semibold">
                              {timelineTarget.refundAmount !== null && timelineTarget.refundAmount !== undefined
                                ? formatUsd(timelineTarget.refundAmount)
                                : '$0.00'}
                            </Text>
                          </MetadataListItem>
                          <MetadataListItem label="Settlement Status">
                            {timelineTarget.refundStatus || 'None'}
                          </MetadataListItem>
                        </MetadataList>
                      </VStack>
                    </Card>
                  )}
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <HStack gap={2} vAlign="center">
                  {!timelinePending && timelineTarget?.status === 'Active' && (
                    <>
                      <Button
                        variant="secondary"
                        label="Request Suspend"
                        onClick={() => {
                          const target = timelineTarget;
                          setTimelineTarget(null);
                          setRequestConn(target);
                          setRequestAction('Suspend');
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Request Terminate"
                        onClick={() => {
                          const target = timelineTarget;
                          setTimelineTarget(null);
                          setRequestConn(target);
                          setRequestAction('Terminate');
                        }}
                      />
                    </>
                  )}
                  {!timelinePending && timelineTarget?.status === 'TemporarilyInactive' && (
                    <>
                      <Button
                        variant="primary"
                        label="Request Reactivate"
                        onClick={() => {
                          const target = timelineTarget;
                          setTimelineTarget(null);
                          setRequestConn(target);
                          setRequestAction('Reactivate');
                        }}
                      />
                      <Button
                        variant="destructive"
                        label="Request Terminate"
                        onClick={() => {
                          const target = timelineTarget;
                          setTimelineTarget(null);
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
                  onClick={() => setTimelineTarget(null)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      <SubmitLifecycleRequestDialog
        connection={requestConn}
        action={requestAction}
        onClose={() => {
          setRequestConn(null);
          setRequestAction(null);
        }}
        onSubmitted={() => setLocalRefresh((v) => v + 1)}
      />
    </Card>
  );
}
