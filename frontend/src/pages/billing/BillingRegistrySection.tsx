/**
 * Billing connected accounts registry, financial KPI overview, and batch invoice inspection section.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Selector } from '@astryxdesign/core/Selector';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  BillingStatusPill,
  CopyableId,
  ServiceTypeToken,
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import {
  createBillingRecord,
  getBillingAccount,
  recordPayment,
} from '../../services/billingApi';
import {
  ApiError,
  type BillingView,
  type CreateInvoiceInput,
  type RecordPaymentInput,
} from '../../types/nexus';
import { BillingAccountDrawer } from './BillingAccountDrawer';
import {
  BILLING_STATUS_FILTER_ITEMS,
  computeCollectedAmount,
  formatBillingError,
  normalizeAccountId,
  parseAccountIdMetadata,
  type BillingRow,
  type BillingSectionProps,
  type BillingStatusFilter,
} from './billingTypes';

export function BillingRegistrySection({
  records,
  citiesByCode,
  onRecordUpsert,
  onCountChange,
  initialStatusFilter = 'ALL',
}: BillingSectionProps & { initialStatusFilter?: BillingStatusFilter }): JSX.Element {
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<BillingStatusFilter>(initialStatusFilter);
  const [searchInput, setSearchInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerRecord, setDrawerRecord] = useState<BillingView | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const drawerSeqRef = useRef(0);
  const generatingBillRef = useRef(false);
  const processingPaymentRef = useRef(false);
  const recordsRef = useRef(records);

  useLayoutEffect(() => {
    recordsRef.current = records;
  }, [records]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    onCountChange(records.length);
  }, [onCountChange, records.length]);

  const syncedDrawerRecord = useMemo(() => {
    if (!drawerRecord) return null;
    return records.find((item) => item.accountId === drawerRecord.accountId) ?? drawerRecord;
  }, [drawerRecord, records]);

  const filteredRows = useMemo<BillingRow[]>(() => {
    const needle = searchInput.trim().toLowerCase();
    return records
      .filter((rec) => {
        if (statusFilter !== 'ALL' && rec.status !== statusFilter) {
          return false;
        }
        if (!needle) return true;
        return (
          rec.accountId.toLowerCase().includes(needle) ||
          rec.orderId.toLowerCase().includes(needle) ||
          rec.customerName.toLowerCase().includes(needle) ||
          rec.planName.toLowerCase().includes(needle)
        );
      })
      .map((rec) => ({ ...rec }));
  }, [records, searchInput, statusFilter]);

  const pagination = useClientPagination(filteredRows, {
    resetKey: `${statusFilter}::${searchInput.trim().toLowerCase()}`,
  });

  const handleCreateBill = async (accountId: string, input?: CreateInvoiceInput): Promise<boolean> => {
    const normalized = normalizeAccountId(accountId);
    if (!normalized || generatingBillRef.current || processingPaymentRef.current) {
      return false;
    }
    generatingBillRef.current = true;
    setBusyAccountId(normalized);
    setActionError(null);
    setDrawerError(null);

    try {
      const updated = await createBillingRecord(normalized, input);
      if (!isMountedRef.current) return false;
      onRecordUpsert(updated);
      setDrawerRecord((prev) =>
        prev && prev.accountId === updated.accountId ? updated : prev,
      );
      toast({
        body: `Created billing record for ${updated.accountId} (${formatUsd(updated.amount)}, Unpaid).`,
      });
      return true;
    } catch (err) {
      if (!isMountedRef.current) return false;
      const msg = formatBillingError(
        err,
        normalized,
        `Could not create billing record for ${normalized}.`,
      );
      setActionError(msg);
      if (drawerOpen) {
        setDrawerError(msg);
      }
      return false;
    } finally {
      generatingBillRef.current = false;
      if (isMountedRef.current) {
        setBusyAccountId(null);
      }
    }
  };

  const handleRecordPayment = async (accountId: string, input?: RecordPaymentInput) => {
    const normalized = normalizeAccountId(accountId);
    if (
      !normalized ||
      processingPaymentRef.current ||
      generatingBillRef.current
    ) {
      return false;
    }
    const prevRecord =
      recordsRef.current.find((r) => r.accountId === normalized) ??
      (drawerRecord?.accountId === normalized ? drawerRecord : null);
    processingPaymentRef.current = true;
    setBusyAccountId(normalized);
    setActionError(null);
    setDrawerError(null);

    try {
      const updated = await recordPayment(normalized, input);
      if (!isMountedRef.current) return false;
      onRecordUpsert(updated);
      setDrawerRecord((prev) =>
        prev && prev.accountId === updated.accountId ? updated : prev,
      );
      const collectedAmount = computeCollectedAmount(prevRecord, updated, input?.amount);
      toast({
        body: `Recorded full payment of ${formatUsd(collectedAmount)} for ${updated.accountId}.`,
      });
      return true;
    } catch (err) {
      if (!isMountedRef.current) return false;
      const msg = formatBillingError(
        err,
        normalized,
        `Could not record payment for ${normalized}.`,
      );
      setActionError(msg);
      if (drawerOpen) {
        setDrawerError(msg);
      }
      if (err instanceof ApiError && err.status === 409) {
        void getBillingAccount(normalized)
          .then((fresh) => {
            if (!isMountedRef.current) return;
            onRecordUpsert(fresh);
            setDrawerRecord((prev) =>
              prev && prev.accountId === fresh.accountId ? fresh : prev,
            );
          })
          .catch(() => { });
      }
      return false;
    } finally {
      processingPaymentRef.current = false;
      if (isMountedRef.current) {
        setBusyAccountId(null);
      }
    }
  };

  const handleOpenDrawer = (record: BillingView) => {
    drawerSeqRef.current += 1;
    setDrawerRecord(record);
    setDrawerError(null);
    setDrawerLoading(false);
    setDrawerOpen(true);
  };

  const handleRefreshDrawer = async (accountId: string) => {
    const normalized = normalizeAccountId(accountId);
    if (!normalized) return;
    const seq = ++drawerSeqRef.current;
    setDrawerLoading(true);
    setDrawerError(null);
    try {
      const fresh = await getBillingAccount(normalized);
      if (!isMountedRef.current || seq !== drawerSeqRef.current) return;
      setDrawerRecord(fresh);
      onRecordUpsert(fresh);
    } catch (err) {
      if (!isMountedRef.current || seq !== drawerSeqRef.current) return;
      setDrawerError(
        formatBillingError(err, normalized, `Could not refresh account ${normalized}.`),
      );
    } finally {
      if (isMountedRef.current && seq === drawerSeqRef.current) {
        setDrawerLoading(false);
      }
    }
  };

  const handleDrawerOpenChange = (open: boolean) => {
    setDrawerOpen(open);
    if (!open) {
      drawerSeqRef.current += 1;
      setDrawerLoading(false);
    }
  };

  const columns: TableColumn<BillingRow>[] = [
    {
      key: 'accountId',
      header: 'Account / Order',
      width: pixel(215),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          <CopyableId value={row.accountId} label="Account ID" />
          <Text type="supporting" size="sm">
            {row.orderId}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      width: proportional(1.2, { minWidth: 135 }),
      renderCell: (row) => <Text weight="semibold">{row.customerName}</Text>,
    },
    {
      key: 'planName',
      header: 'Service Plan',
      width: proportional(1.3, { minWidth: 150 }),
      renderCell: (row) => {
        const meta = parseAccountIdMetadata(row.accountId);
        return (
          <VStack gap={0.5} hAlign="start">
            <Text type="body">{row.planName}</Text>
            {meta ? <ServiceTypeToken type={meta.serviceType} /> : null}
          </VStack>
        );
      },
    },
    {
      key: 'amount',
      header: 'Amount',
      width: pixel(105),
      align: 'end',
      renderCell: (row) => (
        <Text weight="semibold" hasTabularNumbers>
          {formatUsd(row.amount)}
        </Text>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(110),
      renderCell: (row) => <BillingStatusPill status={row.status} />,
    },
    {
      key: 'paidAt',
      header: 'Paid (UTC)',
      width: pixel(160),
      renderCell: (row) =>
        row.paidAt ? (
          <Timestamp value={row.paidAt} format="date_time" timezoneID="UTC" isTimezoneShown />
        ) : (
          <Text type="supporting">Not yet paid</Text>
        ),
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
          onClick={() => handleOpenDrawer(row)}
        />
      ),
    },
  ];

  return (
    <Card padding={6}>
      <VStack gap={5}>
          <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
            <Selector
              label="Billing Status"
              isLabelHidden
              options={BILLING_STATUS_FILTER_ITEMS}
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as BillingStatusFilter)}
              width={180}
            />

            <TextInput
              type="search"
              label="Filter Billing Registry"
              isLabelHidden
              placeholder="Account ID, order, customer, or plan..."
              startIcon={<Icon icon="search" />}
              hasClear
              width={290}
              value={searchInput}
              onChange={setSearchInput}
            />
          </HStack>

          <ApiErrorBanner
            title="Registry action failed"
            error={actionError}
            onDismiss={() => setActionError(null)}
          />

          <Table<BillingRow>
            aria-label="Billing Accounts Registry"
            density="compact"
            dividers="rows"
            hasHover
            idKey="accountId"
            columns={columns}
            data={pagination.paginatedItems}
            rowIndexStart={pagination.rowIndexStart}
            rowCount={pagination.totalItems}
            emptyState={
              <EmptyState
                title={
                  records.length === 0
                    ? 'No billing accounts available'
                    : 'No matching billing accounts'
                }
                description={
                  records.length === 0
                    ? 'Connected customer accounts will appear here automatically once Technical activates an order.'
                    : 'Try clearing the search query or switching the billing status filter to All Statuses.'
                }
                icon={<Icon icon="info" />}
                actions={
                  records.length === 0 ? undefined : (
                    <Button
                      variant="secondary"
                      label="Reset Filters"
                      onClick={() => {
                        setStatusFilter('ALL');
                        setSearchInput('');
                      }}
                    />
                  )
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
            label="Billing accounts registry pagination"
          />
        </VStack>

      <BillingAccountDrawer
        record={syncedDrawerRecord}
        citiesByCode={citiesByCode}
        isOpen={drawerOpen}
        onOpenChange={handleDrawerOpenChange}
        isLoading={drawerLoading}
        actionLoading={busyAccountId !== null}
        error={drawerError}
        onDismissError={() => setDrawerError(null)}
        onRefresh={(id) => void handleRefreshDrawer(id)}
        onCreateBill={handleCreateBill}
        onRecordPayment={handleRecordPayment}
      />
    </Card>
  );
}
