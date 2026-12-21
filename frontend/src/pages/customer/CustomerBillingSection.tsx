/**
 * Customer connections lifecycle, itemized invoices, and online invoice payment (/customer/billing).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token, type TokenColor } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  BillingStatusPill,
  CopyableId,
  OrderStatusPill,
  ServiceTypeToken,
  StatusLabel,
  formatUsd,
  lastPaymentAt,
} from '../../components/StatusViews';
import { PaymentHistory } from '../shared/PaymentHistory';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { apiRequest } from '../../services/apiClient';
import {
  capturePayPalOrder,
  createPayPalOrder,
  getBilling,
  getConnections,
  getProfile,
} from '../../services/customerApi';
import { getPublicCities } from '../../services/publicApi';
import type {
  BillingStatus,
  BillingView,
  CityView,
  ConnectionLifecycleView,
  CustomerProfileView,
  DepositView,
} from '../../types/nexus';
import {
  extractErrorMessage,
  formatCityDisplay,
  type BillingRow,
  type CustomerSectionProps,
  type InvoiceRow,
} from './customerTypes';

type BillingFilter = 'ALL' | BillingStatus;
type PayPalDialogMode = 'confirm' | 'capturing' | 'receipt';

interface PendingPayPalCapture {
  accountId: string;
  paypalOrderId: string;
  invoiceId: number | null;
}

function withCapturedAccount(accounts: BillingView[], captured: BillingView): BillingView[] {
  const index = accounts.findIndex((account) => account.accountId === captured.accountId);
  if (index === -1) return [captured, ...accounts];
  return accounts.map((account, i) => (i === index ? captured : account));
}

interface PayPalReceiptState {
  captureId: string;
  paypalOrderId: string;
  payerEmail: string | null;
  accountId: string;
  invoiceNumber: string;
  amountPaid: number;
  status: string;
  receiptCode: string | null;
}

function getRefundColor(status?: string | null): TokenColor {
  switch (status) {
    case 'Collected':
    case 'Waived':
    case 'Refunded':
    case 'Processed':
      return 'green';
    case 'Pending':
    case 'RefundPending':
    case 'PartiallyCollected':
    case 'Uncollected':
      return 'yellow';
    case 'Forfeited':
      return 'red';
    default:
      return 'gray';
  }
}

function formatDepositStatusLabel(status?: string | null): string {
  switch (status) {
    case 'RefundPending':
      return 'Refund Pending';
    case 'PartiallyCollected':
      return 'Partially Collected';
    case 'Uncollected':
      return 'Awaiting Deposit';
    default:
      return status || 'None';
  }
}

function renderInvoiceStatus(status: string): JSX.Element {
  if (status === 'Paid' || status === 'Unpaid' || status === 'NotBilled') {
    return <BillingStatusPill status={status as BillingStatus} />;
  }
  if (status === 'RolledOver') {
    return <StatusLabel variant="neutral" label="Rolled Over" />;
  }
  return <StatusLabel variant="neutral" label={status} />;
}

export function CustomerBillingSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: CustomerSectionProps): JSX.Element {
  const toast = useToast();

  const [connections, setConnections] = useState<ConnectionLifecycleView[]>([]);
  const [billingAccounts, setBillingAccounts] = useState<BillingView[]>([]);
  const [deposits, setDeposits] = useState<DepositView[]>([]);
  const [cities, setCities] = useState<CityView[]>([]);
  const [profile, setProfile] = useState<CustomerProfileView | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<BillingFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Billing Account Drawer state
  const [drawerRecord, setDrawerRecord] = useState<BillingView | null>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'invoices' | 'payments'>('overview');

  // Real PayPal Sandbox Checkout Dialog state
  const [payDialogOpen, setPayDialogOpen] = useState(false);
  const [payMode, setPayMode] = useState<PayPalDialogMode>('confirm');
  const [payTarget, setPayTarget] = useState<BillingView | null>(null);
  const [pendingCapture, setPendingCapture] = useState<PendingPayPalCapture | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [payReceipt, setPayReceipt] = useState<PayPalReceiptState | null>(null);
  const [paypalCancelBanner, setPaypalCancelBanner] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('paypalCancelled') !== '1') return null;
    const paypalAccount = params.get('paypalAccount');
    return paypalAccount
      ? `PayPal Sandbox checkout for account ${paypalAccount} was cancelled. Your invoice remains unpaid.`
      : 'PayPal Sandbox checkout was cancelled. Your invoice remains unpaid.';
  });

  const isMountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const activeLoad = useRef<{ captured?: BillingView } | null>(null);
  const submittingRef = useRef(false);
  const returnHandledRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeLoad.current = null;
    };
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      const load: { captured?: BillingView } = {};
      activeLoad.current = load;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [connList, billList, depositList, cityList, profileData] = await Promise.all([
          getConnections(),
          getBilling(),
          apiRequest<DepositView[]>('/customer/deposits').catch(() => [] as DepositView[]),
          getPublicCities(),
          getProfile(),
        ]);
        if (activeLoad.current !== load) return;
        // A capture may have settled while this earlier billing snapshot was in flight.
        const accounts = load.captured ? withCapturedAccount(billList, load.captured) : billList;
        setConnections(connList);
        setBillingAccounts(accounts);
        setDrawerRecord((prev) =>
          prev ? accounts.find((account) => account.accountId === prev.accountId) ?? null : null,
        );
        setDeposits(depositList);
        setCities(cityList);
        setProfile(profileData);
        onCountChange(accounts.length);
      } catch (err) {
        if (activeLoad.current !== load) return;
        setLoadError(extractErrorMessage(err, 'Failed to load connections and billing accounts.'));
      } finally {
        if (activeLoad.current === load) {
          activeLoad.current = null;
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

  const connectionsByAccountId = useMemo(
    () => new Map(connections.map((c) => [c.accountId, c])),
    [connections],
  );
  const depositsByOrderId = useMemo(
    () => new Map(deposits.map((d) => [d.orderId, d])),
    [deposits],
  );
  const drawerConnection = drawerRecord
    ? connectionsByAccountId.get(drawerRecord.accountId) ?? null
    : null;
  const drawerDeposit = drawerRecord
    ? depositsByOrderId.get(drawerRecord.orderId) ?? null
    : null;

  const openDrawer = useCallback((record: BillingView) => {
    setDrawerTab('overview');
    setDrawerRecord(record);
  }, []);

  const filteredBilling = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return billingAccounts.filter((b) => {
      if (statusFilter !== 'ALL' && b.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.accountId.toLowerCase().includes(q) ||
        b.orderId.toLowerCase().includes(q) ||
        b.planName.toLowerCase().includes(q)
      );
    });
  }, [billingAccounts, searchQuery, statusFilter]);

  const billingRows = useMemo<BillingRow[]>(
    () => filteredBilling.map((b) => ({ ...b })),
    [filteredBilling],
  );
  const billingPagination = useClientPagination(billingRows, {
    resetKey: `${statusFilter}::${searchQuery.trim()}`,
  });

  const drawerInvoiceRows = useMemo<InvoiceRow[]>(
    () => (drawerRecord?.invoices ?? []).map((inv) => ({ ...inv })),
    [drawerRecord?.invoices],
  );
  const invoicePagination = useClientPagination(drawerInvoiceRows, {
    resetKey: drawerRecord?.accountId ?? '',
  });

  const executePayPalCapture = useCallback(
    async (captureArgs: PendingPayPalCapture) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setPayDialogOpen(true);
      setPayMode('capturing');
      setPendingCapture(captureArgs);
      setPayError(null);
      setPaying(true);
      try {
        const result = await capturePayPalOrder(
          captureArgs.accountId,
          captureArgs.paypalOrderId,
          captureArgs.invoiceId,
        );
        if (!isMountedRef.current) return;

        const updated = result.billing;
        const matchedPayment =
          (updated.payments ?? []).find(
            (p) => !p.isReversed && p.reference === result.captureId,
          ) ??
          (updated.payments ?? []).find(
            (p) =>
              !p.isReversed &&
              p.channel === 'CustomerPortal' &&
              (captureArgs.invoiceId == null || p.invoiceId === captureArgs.invoiceId),
          ) ??
          null;

        if (activeLoad.current) activeLoad.current.captured = updated;
        setBillingAccounts((prev) => withCapturedAccount(prev, updated));
        setDrawerRecord((prev) => (prev?.accountId === updated.accountId ? updated : prev));
        setPayReceipt({
          captureId: result.captureId,
          paypalOrderId: result.payPalOrderId,
          payerEmail: result.payerEmail ?? null,
          accountId: updated.accountId,
          invoiceNumber:
            matchedPayment?.invoiceNumber ||
            updated.invoiceNumber ||
            (captureArgs.invoiceId ? `INV-${captureArgs.invoiceId}` : 'Current Invoice'),
          amountPaid: result.amountPaid,
          status: updated.status === 'Paid' ? 'Paid' : updated.status,
          receiptCode: matchedPayment?.receiptCode ?? null,
        });
        setPendingCapture(null);
        setPayMode('receipt');
        toast({
          body: `PayPal payment of ${formatUsd(result.amountPaid)} (${result.captureId}) confirmed for account ${updated.accountId}.`,
        });
      } catch (err) {
        if (!isMountedRef.current) return;
        setPayError(extractErrorMessage(err, 'Could not capture PayPal Sandbox payment.'));
        // The response may have been lost after settlement. Keep the original ID for retry.
        void loadData(true);
      } finally {
        submittingRef.current = false;
        if (isMountedRef.current) {
          setPaying(false);
        }
      }
    },
    [loadData, toast],
  );

  useEffect(() => {
    if (returnHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const cancelled = params.get('paypalCancelled');
    const paypalAccount = params.get('paypalAccount');
    const token = params.get('token');
    const invoiceParam = params.get('paypalInvoice');

    if (!cancelled && !(paypalAccount && token)) return;
    returnHandledRef.current = true;
    window.history.replaceState({}, '', window.location.pathname);

    if (cancelled === '1') {
      return;
    }

    if (paypalAccount && token) {
      const parsedInvoice = invoiceParam ? Number(invoiceParam) : NaN;
      const invoiceId = Number.isInteger(parsedInvoice) && parsedInvoice > 0 ? parsedInvoice : null;
      queueMicrotask(() => {
        if (!isMountedRef.current) return;
        void executePayPalCapture({
          accountId: paypalAccount,
          paypalOrderId: token,
          invoiceId,
        });
      });
    }
  }, [executePayPalCapture]);

  const openPayDialog = (record: BillingView) => {
    setPaypalCancelBanner(null);
    setPayTarget(record);
    setPendingCapture(null);
    setPayReceipt(null);
    setPayError(null);
    setPayMode('confirm');
    setPayDialogOpen(true);
  };

  const closePayDialog = () => {
    if (paying || submittingRef.current) return;
    setPayDialogOpen(false);
    setPayTarget(null);
    setPendingCapture(null);
    setPayError(null);
    setPayReceipt(null);
    setPayMode('confirm');
  };

  const handleProceedToPayPal = async () => {
    if (!payTarget || submittingRef.current || paying) return;
    setPayError(null);
    submittingRef.current = true;
    setPaying(true);
    try {
      const order = await createPayPalOrder(payTarget.accountId, payTarget.invoiceId ?? null);
      if (!isMountedRef.current) return;
      window.location.assign(order.approveUrl);
    } catch (err) {
      submittingRef.current = false;
      if (!isMountedRef.current) return;
      setPaying(false);
      setPayError(extractErrorMessage(err, 'Could not start PayPal Sandbox checkout.'));
    }
  };

  const billingColumns: TableColumn<BillingRow>[] = [
    {
      key: 'accountId',
      header: 'Account ID',
      width: pixel(198),
      renderCell: (b) => <CopyableId value={b.accountId} label="Account ID" />,
    },
    {
      key: 'plan',
      header: 'Plan & Service',
      width: proportional(1.5, { minWidth: 185 }),
      renderCell: (b) => {
        const conn = connectionsByAccountId.get(b.accountId);
        return (
          <VStack gap={1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text weight="semibold">{b.planName}</Text>
              {conn && <ServiceTypeToken type={conn.type} />}
            </HStack>
            <Text type="supporting">
              Order {b.orderId} ·{' '}
              {b.connectionCount && b.connectionCount > 1
                ? `${b.connectionCount} connections (Bulk)`
                : '1 connection'}
            </Text>
          </VStack>
        );
      },
    },
    {
      key: 'connection',
      header: 'Connection',
      width: pixel(138),
      renderCell: (b) => {
        const conn = connectionsByAccountId.get(b.accountId);
        return conn ? <OrderStatusPill status={conn.status} /> : <Text type="supporting">—</Text>;
      },
    },
    {
      key: 'status',
      header: 'Billing Status',
      width: pixel(118),
      renderCell: (b) => <BillingStatusPill status={b.status} />,
    },
    {
      key: 'due',
      header: 'Balance Due',
      width: pixel(104),
      align: 'end',
      renderCell: (b) =>
        b.status === 'NotBilled' ? (
          <Text type="supporting">—</Text>
        ) : (
          <Text weight="bold" hasTabularNumbers>
            {formatUsd(b.dueAmount ?? (b.status === 'Paid' ? 0 : b.amount))}
          </Text>
        ),
    },
    {
      key: 'paidAt',
      header: 'Last Payment',
      width: pixel(114),
      renderCell: (b) => {
        const at = lastPaymentAt(b);
        return at ? (
          <Timestamp value={at} format="date" />
        ) : (
          <Text type="supporting">No payments</Text>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(180),
      align: 'end',
      renderCell: (b) => {
        const canPay = b.status === 'Unpaid';
        if (!canPay) {
          return (
            <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
              <Button
                size="sm"
                variant="secondary"
                label="View"
                onClick={() => openDrawer(b)}
              />
            </HStack>
          );
        }

        const menuItems: DropdownMenuOption[] = [
          {
            id: 'details',
            label: 'View Details',
            onClick: () => openDrawer(b),
          },
        ];

        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            <Button
              size="sm"
              variant="primary"
              label="Pay with PayPal"
              isDisabled={isSuspended}
              onClick={() => openPayDialog(b)}
            />
            <MoreMenu
              size="sm"
              variant="ghost"
              alignment="end"
              label="More actions"
              items={menuItems}
            />
          </HStack>
        );
      },
    },
  ];

  const invoiceColumns: TableColumn<InvoiceRow>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice & Period',
      width: proportional(1.8, { minWidth: 230 }),
      renderCell: (inv) => (
        <VStack gap={0.5}>
          <CopyableId value={inv.invoiceNumber} label="Invoice Number" />
          <Text type="supporting">
            <Timestamp value={inv.billingPeriodStart} format="date" />
            {' – '}
            <Timestamp value={inv.billingPeriodEnd} format="date" />
          </Text>
        </VStack>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      width: pixel(90),
      align: 'end',
      renderCell: (inv) => (
        <Text weight="semibold" hasTabularNumbers>
          {formatUsd(inv.totalAmount)}
        </Text>
      ),
    },
    {
      key: 'due',
      header: 'Due',
      width: pixel(90),
      align: 'end',
      renderCell: (inv) => (
        <Text weight="semibold" hasTabularNumbers>
          {formatUsd(inv.dueAmount)}
        </Text>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(120),
      renderCell: (inv) => renderInvoiceStatus(inv.status),
    },
  ];


  return (
    <VStack gap={5}>
      <ApiErrorBanner
        title="Failed to load billing records"
        error={loadError}
        onDismiss={() => setLoadError(null)}
      />

      {isSuspended && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          title="Account Suspended"
          description="Your account is suspended. Online invoice payments are blocked until an administrator reactivates your account."
        />
      )}

      {paypalCancelBanner && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          isDismissable
          onDismiss={() => setPaypalCancelBanner(null)}
          title="PayPal Checkout Cancelled"
          description={paypalCancelBanner}
        />
      )}

      <Card padding={5}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
            <HStack gap={2} vAlign="center">
              <Heading level={2}>Connections & Billing</Heading>
              <Badge variant="neutral" label={filteredBilling.length} />
            </HStack>

            <HStack gap={3} vAlign="center" wrap="wrap">
              <SegmentedControl
                label="Filter billing accounts by status"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as BillingFilter)}
                size="sm"
              >
                <SegmentedControlItem value="ALL" label="All" />
                <SegmentedControlItem value="Unpaid" label="Unpaid" />
                <SegmentedControlItem value="Paid" label="Paid" />
                <SegmentedControlItem value="NotBilled" label="Not Billed" />
              </SegmentedControl>
              <TextInput
                type="search"
                label="Search Billing Accounts"
                isLabelHidden
                startIcon={<Icon icon="search" />}
                placeholder="Account ID, Order ID, or plan..."
                hasClear
                width={260}
                value={searchQuery}
                onChange={setSearchQuery}
              />
            </HStack>
          </HStack>

          {loading && billingAccounts.length === 0 ? (
            <Center padding={6}>
              <VStack gap={3} hAlign="center">
                <Spinner size="lg" label="Loading billing accounts..." />
                <Text type="supporting">Loading account invoices and payments...</Text>
              </VStack>
            </Center>
          ) : (
            <>
              <Table<BillingRow>
                aria-label="Connections and Billing"
                density="compact"
                dividers="rows"
                hasHover
                idKey="accountId"
                columns={billingColumns}
                data={billingPagination.paginatedItems}
                rowIndexStart={billingPagination.rowIndexStart}
                rowCount={billingPagination.totalItems}
                emptyState={
                  <EmptyState
                    title="No billing accounts found"
                    description="Billing records appear once a connection is activated."
                    icon={<Icon icon="search" />}
                    isCompact
                  />
                }
              />
              <TablePaginationFooter
                page={billingPagination.page}
                pageSize={billingPagination.pageSize}
                totalItems={billingPagination.totalItems}
                onPageChange={billingPagination.setPage}
                onPageSizeChange={billingPagination.setPageSize}
                label="Customer billing pagination"
              />
            </>
          )}
        </VStack>
      </Card>

      <Drawer
        isOpen={drawerRecord !== null}
        onOpenChange={(open) => {
          if (!open) setDrawerRecord(null);
        }}
        label={drawerRecord ? `Account ${drawerRecord.accountId}` : 'Account Details'}
        width={640}
      >
        <Layout
          header={
            <DrawerHeader
              title={drawerRecord ? drawerRecord.planName : 'Account Details'}
              subtitle={drawerRecord ? `${drawerRecord.accountId} · Order ${drawerRecord.orderId}` : undefined}
              endContent={drawerRecord ? <BillingStatusPill status={drawerRecord.status} /> : undefined}
              onOpenChange={(open) => {
                if (!open) setDrawerRecord(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {drawerRecord && (
                <VStack gap={4}>
                  <Card variant="muted" padding={4}>
                    <Grid columns={3} gap={3}>
                      <VStack gap={0.5}>
                        <Text type="supporting">Current Invoice</Text>
                        <Text weight="semibold" hasTabularNumbers>
                          {drawerRecord.status === 'NotBilled'
                            ? 'Not Billed'
                            : formatUsd(drawerRecord.totalAmount ?? drawerRecord.amount)}
                        </Text>
                      </VStack>
                      <VStack gap={0.5}>
                        <Text type="supporting">Paid (Current)</Text>
                        <Text weight="semibold" hasTabularNumbers>
                          {formatUsd(drawerRecord.paidAmount ?? 0)}
                        </Text>
                      </VStack>
                      <VStack gap={0.5}>
                        <Text type="supporting">Balance Due</Text>
                        <Text weight="bold" hasTabularNumbers>
                          {formatUsd(
                            drawerRecord.status === 'NotBilled'
                              ? 0
                              : (drawerRecord.dueAmount ??
                                  (drawerRecord.status === 'Paid' ? 0 : drawerRecord.amount)),
                          )}
                        </Text>
                      </VStack>
                    </Grid>
                  </Card>

                  <SegmentedControl
                    label="Account details section"
                    value={drawerTab}
                    onChange={(val) =>
                      setDrawerTab(val as 'overview' | 'invoices' | 'payments')
                    }
                  >
                    <SegmentedControlItem value="overview" label="Overview" />
                    <SegmentedControlItem
                      value="invoices"
                      label={`Invoices (${drawerRecord.invoices?.length ?? 0})`}
                    />
                    <SegmentedControlItem
                      value="payments"
                      label={`Payments (${drawerRecord.payments?.length ?? 0})`}
                    />
                  </SegmentedControl>

                  {drawerTab === 'overview' && (
                    <VStack gap={4}>
                      <MetadataList columns={2} title={<Heading level={4}>Connection Details</Heading>}>
                        <MetadataListItem label="Account ID">
                          <CopyableId value={drawerRecord.accountId} label="Account ID" />
                        </MetadataListItem>
                        <MetadataListItem label="Order ID">
                          <CopyableId value={drawerRecord.orderId} label="Order ID" />
                        </MetadataListItem>
                        {drawerConnection && (
                          <>
                            <MetadataListItem label="Connection Status">
                              <OrderStatusPill status={drawerConnection.status} />
                            </MetadataListItem>
                            <MetadataListItem label="Territory City">
                              {formatCityDisplay(drawerConnection.cityCode, cities)}
                            </MetadataListItem>
                            <MetadataListItem label="Lifecycle">
                              {drawerConnection.status === 'TemporarilyInactive'
                                ? drawerConnection.suspendReason || 'Temporarily suspended'
                                : drawerConnection.status === 'PermanentlyInactive'
                                  ? `Terminated ${drawerConnection.terminatedAt ? drawerConnection.terminatedAt.slice(0, 10) : ''}`
                                  : (
                                      <HStack gap={1} vAlign="center">
                                        <Text>Activated</Text>
                                        <Timestamp value={drawerConnection.activatedAt} format="date" />
                                      </HStack>
                                    )}
                            </MetadataListItem>
                          </>
                        )}
                      </MetadataList>

                      <Divider />

                      <MetadataList columns={2} title={<Heading level={4}>Current Bill Breakdown</Heading>}>
                        <MetadataListItem label="Plan Rental">
                          {formatUsd(drawerRecord.rentalAmount ?? drawerRecord.amount)}
                        </MetadataListItem>
                        <MetadataListItem label="Service Tax (12.24%)">
                          {formatUsd(drawerRecord.taxAmount ?? 0)}
                        </MetadataListItem>
                        {(drawerRecord.callUsageAmount ?? 0) > 0 && (
                          <MetadataListItem label="Call Usage">
                            {formatUsd(drawerRecord.callUsageAmount ?? 0)}
                          </MetadataListItem>
                        )}
                        {(drawerRecord.equipmentFee ?? 0) > 0 && (
                          <MetadataListItem label="Equipment Fee">
                            {formatUsd(drawerRecord.equipmentFee ?? 0)}
                          </MetadataListItem>
                        )}
                        {(drawerRecord.previousDueBalance ?? 0) > 0 && (
                          <MetadataListItem label="Previous Arrears">
                            {formatUsd(drawerRecord.previousDueBalance ?? 0)}
                          </MetadataListItem>
                        )}
                        {(drawerRecord.discountAmount ?? 0) > 0 && (
                          <MetadataListItem label="Recorded Discount">
                            {`${drawerRecord.discountPercent ?? 0}% (-${formatUsd(drawerRecord.discountAmount ?? 0)})`}
                          </MetadataListItem>
                        )}
                      </MetadataList>

                      <Divider />

                      <MetadataList columns={2} title={<Heading level={4}>Security Deposit</Heading>}>
                        <MetadataListItem label="Deposit Status">
                          <Token
                            size="sm"
                            color={getRefundColor(
                              drawerDeposit?.status ?? drawerConnection?.refundStatus,
                            )}
                            label={formatDepositStatusLabel(
                              drawerDeposit?.status ?? drawerConnection?.refundStatus,
                            )}
                          />
                        </MetadataListItem>
                        <MetadataListItem label="Held / Refundable">
                          <Text weight="semibold" hasTabularNumbers>
                            {drawerDeposit
                              ? drawerDeposit.refundableAmount > 0
                                ? `${formatUsd(drawerDeposit.refundableAmount)} refundable`
                                : drawerDeposit.balance > 0
                                  ? `${formatUsd(drawerDeposit.balance)} held`
                                  : drawerDeposit.refundedAmount > 0
                                    ? `${formatUsd(drawerDeposit.refundedAmount)} refunded`
                                    : formatUsd(0)
                              : formatUsd(drawerConnection?.refundAmount ?? 0)}
                          </Text>
                        </MetadataListItem>
                        {drawerDeposit && (
                          <>
                            <MetadataListItem label="Required Deposit">
                              {formatUsd(drawerDeposit.requiredAmount)}
                            </MetadataListItem>
                            <MetadataListItem label="Collected">
                              {formatUsd(drawerDeposit.collectedAmount)}
                            </MetadataListItem>
                          </>
                        )}
                      </MetadataList>
                    </VStack>
                  )}

                  {drawerTab === 'invoices' && (
                    <VStack gap={3}>
                      <Table<InvoiceRow>
                        aria-label="Customer Invoice History"
                        density="compact"
                        columns={invoiceColumns}
                        data={invoicePagination.paginatedItems}
                        rowIndexStart={invoicePagination.rowIndexStart}
                        rowCount={invoicePagination.totalItems}
                        idKey="id"
                        emptyState={
                          <EmptyState
                            title="No invoices issued yet"
                            description="Invoices will appear here once generated by Billing."
                            icon={<Icon icon="info" />}
                            isCompact
                          />
                        }
                      />
                      <TablePaginationFooter
                        page={invoicePagination.page}
                        pageSize={invoicePagination.pageSize}
                        totalItems={invoicePagination.totalItems}
                        onPageChange={invoicePagination.setPage}
                        onPageSizeChange={invoicePagination.setPageSize}
                        label="Customer invoice history pagination"
                      />
                    </VStack>
                  )}

                  {drawerTab === 'payments' && (
                    <PaymentHistory key={drawerRecord.accountId} record={drawerRecord} hideHeading />
                  )}
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                {drawerRecord && drawerRecord.status === 'Unpaid' && (
                  <Button
                    variant="primary"
                    label="Pay with PayPal"
                    isDisabled={isSuspended}
                    onClick={() => {
                      const target = drawerRecord;
                      setDrawerRecord(null);
                      openPayDialog(target);
                    }}
                  />
                )}
                <Button
                  variant="secondary"
                  label="Close"
                  onClick={() => setDrawerRecord(null)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      <Dialog
        isOpen={payDialogOpen}
        onOpenChange={(open) => {
          if (!open) closePayDialog();
        }}
        purpose={payMode === 'confirm' ? 'form' : 'info'}
        width={600}
      >
        <Layout
          header={
            <DialogHeader
              title={
                payMode === 'confirm'
                  ? 'Pay with PayPal Sandbox'
                  : payMode === 'capturing'
                    ? 'Confirming PayPal Payment'
                    : 'PayPal Payment Confirmed'
              }
              subtitle={
                payMode === 'confirm' && payTarget
                  ? `Account ${payTarget.accountId}`
                  : payMode === 'capturing' && pendingCapture
                    ? `Account ${pendingCapture.accountId}`
                    : payReceipt
                      ? `Account ${payReceipt.accountId}`
                      : undefined
              }
              endContent={<Token size="sm" color="blue" label="PayPal Sandbox" />}
              onOpenChange={(open) => {
                if (!open) closePayDialog();
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="PayPal payment could not be completed"
                  error={payError}
                  onDismiss={() => setPayError(null)}
                />

                {payMode === 'confirm' && payTarget && (
                  <>
                    <Card variant="muted" padding={4}>
                      <VStack gap={3}>
                        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                          <Text type="eyebrow">INVOICE CHECKOUT SUMMARY</Text>
                          <Token size="sm" color="blue" label="Full Balance Only" />
                        </HStack>

                        <VStack gap={1}>
                          <Text type="supporting">Invoice #</Text>
                          {payTarget.invoiceNumber ? (
                            <CopyableId value={payTarget.invoiceNumber} label="Invoice Number" />
                          ) : (
                            <Text weight="medium">Current Invoice</Text>
                          )}
                        </VStack>

                        <Divider />

                        <MetadataList columns={2}>
                          <MetadataListItem label="Merchant">
                            Nexus Communication System
                          </MetadataListItem>
                          <MetadataListItem label="Account ID">
                            <Code>{payTarget.accountId}</Code>
                          </MetadataListItem>
                          <MetadataListItem label="Service Plan">
                            {payTarget.planName}
                          </MetadataListItem>
                          <MetadataListItem label="Full Balance Due">
                            <Text weight="bold" hasTabularNumbers>
                              {`${formatUsd(payTarget.dueAmount ?? payTarget.amount)} USD`}
                            </Text>
                          </MetadataListItem>
                        </MetadataList>
                      </VStack>
                    </Card>

                    <Text type="supporting">
                      You will be redirected to PayPal Sandbox (sandbox.paypal.com) to sign in with
                      a PayPal Sandbox buyer account and approve the full invoice balance. Once
                      approved, PayPal returns you here to capture and settle the invoice.
                    </Text>

                    {paying && (
                      <Card variant="muted" padding={3}>
                        <HStack gap={3} vAlign="center">
                          <Spinner size="sm" label="Connecting to PayPal Sandbox..." />
                          <Text type="supporting">
                            Creating PayPal Sandbox checkout session and redirecting...
                          </Text>
                        </HStack>
                      </Card>
                    )}
                  </>
                )}

                {payMode === 'capturing' && (
                  <Card variant="muted" padding={5}>
                    <Center padding={3}>
                      <VStack gap={3} hAlign="center">
                        {paying ? (
                          <>
                            <Spinner size="lg" label="Capturing PayPal Sandbox payment..." />
                            <Text weight="semibold">Verifying PayPal Sandbox Authorization</Text>
                            <Text type="supporting">
                              Capturing funds through PayPal Orders v2 API and updating your Nexus
                              invoice...
                            </Text>
                          </>
                        ) : (
                          <>
                            <Text weight="semibold">Capture Interrupted</Text>
                            <Text type="supporting">
                              Review the error above and click Retry Capture to finalize your
                              approved PayPal order.
                            </Text>
                          </>
                        )}
                      </VStack>
                    </Center>
                  </Card>
                )}

                {payMode === 'receipt' && payReceipt && (
                  <>
                    <Banner
                      status="success"
                      container="card"
                      collapsible={false}
                      title="PayPal Payment Confirmed"
                      description="Your full invoice balance has been captured through PayPal Sandbox and recorded in Nexus Billing."
                    />
                    <Card variant="muted" padding={4}>
                      <VStack gap={3}>
                        <VStack gap={1}>
                          <Text type="supporting">Invoice #</Text>
                          <CopyableId value={payReceipt.invoiceNumber} label="Invoice Number" />
                        </VStack>

                        <Divider />

                        <MetadataList columns={2}>
                          <MetadataListItem label="PayPal Capture ID">
                            <CopyableId
                              value={payReceipt.captureId}
                              label="PayPal Capture ID"
                            />
                          </MetadataListItem>
                          <MetadataListItem label="Method">
                            <Token size="sm" color="blue" label="PayPal" />
                          </MetadataListItem>
                          <MetadataListItem label="Amount Paid">
                            <Text weight="bold" hasTabularNumbers>
                              {`${formatUsd(payReceipt.amountPaid)} USD`}
                            </Text>
                          </MetadataListItem>
                          <MetadataListItem label="Status">
                            <StatusLabel variant="success" label={payReceipt.status} />
                          </MetadataListItem>
                          <MetadataListItem label="Account ID">
                            <Code>{payReceipt.accountId}</Code>
                          </MetadataListItem>
                          {payReceipt.receiptCode && (
                            <MetadataListItem label="Nexus Receipt">
                              <CopyableId
                                value={payReceipt.receiptCode}
                                label="Nexus Receipt"
                              />
                            </MetadataListItem>
                          )}
                          <MetadataListItem label="PayPal Order ID">
                            <Code>{payReceipt.paypalOrderId}</Code>
                          </MetadataListItem>
                          {payReceipt.payerEmail && (
                            <MetadataListItem label="PayPal Account">
                              {payReceipt.payerEmail}
                            </MetadataListItem>
                          )}
                        </MetadataList>
                      </VStack>
                    </Card>
                  </>
                )}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              {payMode === 'confirm' && (
                <HStack hAlign="end" gap={2}>
                  <Button
                    variant="ghost"
                    label="Cancel"
                    isDisabled={paying}
                    onClick={closePayDialog}
                  />
                  <Button
                    variant="primary"
                    label="Continue to PayPal"
                    isLoading={paying}
                    isDisabled={paying || isSuspended}
                    onClick={() => void handleProceedToPayPal()}
                  />
                </HStack>
              )}
              {payMode === 'capturing' && (
                <HStack hAlign="end" gap={2}>
                  <Button
                    variant="ghost"
                    label="Close"
                    isDisabled={paying}
                    onClick={closePayDialog}
                  />
                  {pendingCapture && !paying && (
                    <Button
                      variant="primary"
                      label="Retry Capture"
                      onClick={() => void executePayPalCapture(pendingCapture)}
                    />
                  )}
                </HStack>
              )}
              {payMode === 'receipt' && (
                <HStack hAlign="end" gap={2}>
                  <Button variant="primary" label="Done" onClick={closePayDialog} />
                </HStack>
              )}
            </LayoutFooter>
          }
        />
      </Dialog>
    </VStack>
  );
}
