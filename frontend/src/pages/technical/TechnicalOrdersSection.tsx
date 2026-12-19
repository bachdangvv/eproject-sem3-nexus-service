/**
 * Technical service order pipeline directory and 5-criteria advanced search section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { VStack } from '@astryxdesign/core/VStack';
import { OrderAdvancedSearchPanel } from '../../components/OrderAdvancedSearchPanel';
import { ActionIconButton } from '../../components/ActionIconButton';
import {
  ApiErrorBanner,
  CopyableId,
  OrderStatusPill,
  ServerTruncationBanner,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCollectionTotalCount } from '../../services/apiClient';
import { getOrders, searchOrders } from '../../services/operationsApi';
import {
  DEFAULT_ADVANCED_SEARCH_FILTERS,
  type OrderAdvancedSearchFilters,
  type OrderView,
} from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import {
  extractErrorMessage,
  isValidOrderCode,
  ORDER_STATUS_FILTER_ITEMS,
  type OrderRow,
  type OrderStatusFilter,
  type TechnicalSectionProps,
} from './technicalTypes';

export function TechnicalOrdersSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
  hidePricing = false,
}: TechnicalSectionProps): JSX.Element {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workflowCode, setWorkflowCode] = useState<string | null>(null);

  const [isAdvancedSearchOpen, setIsAdvancedSearchOpen] = useState(false);
  const [isAdvancedSearchActive, setIsAdvancedSearchActive] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<OrderAdvancedSearchFilters>(
    DEFAULT_ADVANCED_SEARCH_FILTERS,
  );
  const [searchExecutionId, setSearchExecutionId] = useState(0);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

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
        setLoadError(extractErrorMessage(err, 'Failed to load technical orders.'));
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
          order.request.cityCode.toLowerCase().includes(needle) ||
          order.request.address.toLowerCase().includes(needle) ||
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
      width: proportional(1.2, { minWidth: 120 }),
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
      width: proportional(1.1, { minWidth: 120 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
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
      width: pixel(115),
      renderCell: (row) => <Timestamp value={row.createdAt} format="date_time" />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(80),
      align: 'end',
      renderCell: (row) => (
        <ActionIconButton
          action="reports"
          label="Workflow & Reports"
          onClick={() => setWorkflowCode(row.code)}
        />
      ),
    },
  ];

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Selector
              label="Status"
              isLabelHidden
              options={ORDER_STATUS_FILTER_ITEMS}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as OrderStatusFilter)}
              width={190}
            />
            <Button
              variant={isAdvancedSearchOpen ? 'secondary' : 'ghost'}
              label={isAdvancedSearchOpen ? 'Simple' : 'Advanced'}
              icon={<Icon icon="funnel" />}
              onClick={() => setIsAdvancedSearchOpen((prev) => !prev)}
            />
          </HStack>

          <TextInput
            type="search"
            label="Search Orders"
            isLabelHidden
            placeholder="Search Order ID, customer, or Account ID..."
            startIcon={<Icon icon="search" />}
            hasClear
            width={300}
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
              <Text type="supporting">Loading technical service orders...</Text>
            </VStack>
          </Center>
        ) : (
          <>
            <Table<OrderRow>
              aria-label="Technical Service Orders Registry"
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
                      : 'No confirmed orders have been placed yet.'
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
              label="Technical orders pagination"
            />
          </>
        )}
      </VStack>

      <OrderWorkflowDrawer
        orderCode={workflowCode}
        hidePricing={hidePricing}
        onClose={() => setWorkflowCode(null)}
      />
    </Card>
  );
}
