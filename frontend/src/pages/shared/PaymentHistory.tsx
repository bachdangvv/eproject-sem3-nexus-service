import { useEffect, useMemo, useRef, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, CopyableId, formatUsd } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { reversePayment } from '../../services/billingApi';
import { ApiError, type BillingView, type PaymentItemView } from '../../types/nexus';

type PaymentRow = PaymentItemView & Record<string, unknown>;
const channelLabel = (channel: string) => ({
  CityOffice: 'City Office',
  RetailOutlet: 'Retail Outlet',
  CustomerPortal: 'Online (PayPal)',
}[channel] ?? channel);

const methodLabel = (method?: string | null, channel?: string) => {
  if (method === 'PayPal') return 'PayPal';
  if (method) return method;
  return channel === 'CustomerPortal' ? 'PayPal' : 'Cash';
};

export interface PaymentHistoryProps {
  record: BillingView;
  canReverse?: boolean;
  hideHeading?: boolean;
  onReverseSuccess?: (updated: BillingView) => void;
}

/** Read persisted account payments across every billing period. Never turn invoice totals into synthetic receipts. */
export function PaymentHistory({
  record,
  canReverse = false,
  hideHeading = false,
  onReverseSuccess,
}: PaymentHistoryProps) {
  const toast = useToast();
  const [invoice, setInvoice] = useState('ALL');
  const [channel, setChannel] = useState('ALL');
  const [search, setSearch] = useState('');
  const [receiptPayment, setReceiptPayment] = useState<PaymentItemView | null>(null);
  const [reversingPayment, setReversingPayment] = useState<PaymentItemView | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);
  const isMountedRef = useRef(true);
  const reversingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const payments = useMemo(() => record.payments ?? [], [record.payments]);
  const activePayments = useMemo(() => payments.filter(p => !p.isReversed), [payments]);
  const distinctChannels = useMemo(
    () => Array.from(new Set(payments.map(p => p.channel))).sort(),
    [payments],
  );
  const rows = useMemo(() => payments.filter(p =>
    (invoice === 'ALL' || String(p.invoiceId) === invoice) &&
    (channel === 'ALL' || p.channel === channel) &&
    [p.receiptCode, p.invoiceNumber, p.note, p.reference, p.method, p.paidByUsername, p.paidByDisplayName, p.retailShopName]
      .some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))
  ) as PaymentRow[], [payments, invoice, channel, search]);
  const pagination = useClientPagination(rows, { resetKey: `${record.accountId}|${invoice}|${channel}|${search}` });
  const totalActive = (list: PaymentItemView[]) => list.filter(p => !p.isReversed).reduce((sum, p) => sum + p.amount, 0);
  const selectedInvoice = record.invoices?.find(i => String(i.id) === invoice);

  async function handleConfirmReverse() {
    if (!reversingPayment || reversingRef.current || reversing) return;
    if (!reversalReason.trim()) {
      setReversalError('Enter a clear reason for reversing this payment.');
      return;
    }
    const target = reversingPayment;
    reversingRef.current = true;
    setReversing(true);
    setReversalError(null);
    try {
      const updated = await reversePayment(target.id, reversalReason.trim());
      if (!isMountedRef.current) return;
      toast({
        body: `Reversed ${target.receiptCode} (${formatUsd(target.amount)}) and updated invoice balance.`,
      });
      setReversingPayment(null);
      setReversalReason('');
      onReverseSuccess?.(updated);
    } catch (error) {
      if (isMountedRef.current) {
        setReversalError(error instanceof ApiError ? error.message : 'Unable to reverse payment.');
      }
    } finally {
      reversingRef.current = false;
      if (isMountedRef.current) {
        setReversing(false);
      }
    }
  }

  const columns: TableColumn<PaymentRow>[] = [
    {
      key: 'receiptCode',
      header: 'Receipt',
      width: proportional(1.5, { minWidth: 180 }),
      renderCell: p => (
        <VStack gap={0.5}>
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <Text weight="semibold">{p.receiptCode}</Text>
            {p.isReversed && <Token size="sm" color="red" label="Reversed" />}
          </HStack>
          <Timestamp value={p.paidAt} format="date_time" />
          {p.reference && (
            <Text type="supporting">
              {p.method === 'PayPal' || p.reference.startsWith('PP-')
                ? `Txn: ${p.reference}`
                : `Ref: ${p.reference}`}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      width: pixel(96),
      align: 'end',
      renderCell: p => (
        <VStack gap={0.5} hAlign="end">
          <Text weight="semibold" hasTabularNumbers>{formatUsd(p.amount)}</Text>
          {p.method === 'PayPal' ? (
            <Token size="sm" color="blue" label="PayPal" />
          ) : (
            p.method && <Text type="supporting">{p.method}</Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'details',
      header: 'Channel',
      width: proportional(1, { minWidth: 115 }),
      renderCell: p => (
        <VStack gap={0.5}>
          <Text weight="medium">{channelLabel(p.channel)}</Text>
          {p.channel !== 'CustomerPortal' && (p.retailShopName || p.paidByDisplayName || p.paidByUsername) && (
            <Text type="supporting">
              {p.retailShopName || p.paidByDisplayName || p.paidByUsername}
            </Text>
          )}
          {p.isReversed && (
            <Text type="supporting">
              {p.reversalReason ? `Reversed: ${p.reversalReason}` : 'Reversed'}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      width: canReverse ? pixel(145) : pixel(108),
      align: 'end',
      renderCell: p => {
        const isReversible =
          canReverse &&
          !p.isReversed &&
          p.channel !== 'LegacyBilling' &&
          p.invoiceStatus !== 'RolledOver';

        if (!isReversible) {
          return <Button size="sm" variant="secondary" label="Receipt" onClick={() => setReceiptPayment(p)} />;
        }

        const moreItems: DropdownMenuOption[] = [
          {
            id: 'reverse',
            label: 'Reverse Payment',
            variant: 'destructive',
            onClick: () => {
              setReversingPayment(p);
              setReversalReason('');
              setReversalError(null);
            },
          },
        ];

        return (
          <HStack gap={1} hAlign="end" vAlign="center" wrap="nowrap">
            <Button size="sm" variant="secondary" label="Receipt" onClick={() => setReceiptPayment(p)} />
            <MoreMenu
              size="sm"
              variant="ghost"
              alignment="end"
              label="More actions"
              items={moreItems}
            />
          </HStack>
        );
      },
    },
  ];

  const isFiltered = invoice !== 'ALL' || channel !== 'ALL' || search.trim().length > 0;
  const showInvoiceFilter = (record.invoices?.length ?? 0) > 1;
  const showChannelFilter = distinctChannels.length > 1;

  return <VStack gap={3}>
    <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
      {!hideHeading && <Heading level={4}>Payment History</Heading>}
      <Text type="supporting" hasTabularNumbers>
        {isFiltered
          ? `${rows.length} of ${payments.length} · ${formatUsd(totalActive(rows))} paid`
          : `${activePayments.length} ${activePayments.length === 1 ? 'payment' : 'payments'} · ${formatUsd(totalActive(activePayments))} total`}
      </Text>
    </HStack>

    {!!record.paymentHistoryGaps?.length && <Banner status="warning" container="section" collapsible={false}
      title="Payment records mismatch" description="Invoice paid total differs from saved payment records." />}

    {payments.length > 0 && (
      <HStack gap={2} vAlign="end" wrap="wrap">
        {showInvoiceFilter && (
          <Selector
            label="Invoice"
            isLabelHidden
            value={invoice}
            onChange={value => { pagination.setPage(1); setInvoice(value); }}
            options={[
              { value: 'ALL', label: 'All periods' },
              ...(record.invoices ?? []).map(i => ({ value: String(i.id), label: i.invoiceNumber })),
            ]}
          />
        )}
        {showChannelFilter && (
          <Selector
            label="Channel"
            isLabelHidden
            value={channel}
            onChange={value => { pagination.setPage(1); setChannel(value); }}
            options={[
              { value: 'ALL', label: 'All channels' },
              ...distinctChannels.map(c => ({ value: c, label: channelLabel(c) })),
            ]}
          />
        )}
        <TextInput
          type="search"
          label="Search Payments"
          isLabelHidden
          placeholder="Search receipt, Txn ID..."
          startIcon={<Icon icon="search" />}
          hasClear
          width={220}
          value={search}
          onChange={value => { pagination.setPage(1); setSearch(value); }}
        />
      </HStack>
    )}

    {selectedInvoice && (
      <Text type="supporting">
        Invoice {selectedInvoice.status} · Paid {formatUsd(selectedInvoice.paidAmount)} · Due {formatUsd(selectedInvoice.dueAmount)}
      </Text>
    )}

    <Table<PaymentRow>
      aria-label="All-period payment history"
      density="compact"
      dividers="rows"
      hasHover
      columns={columns}
      data={pagination.paginatedItems}
      idKey="id"
      rowIndexStart={pagination.rowIndexStart}
      rowCount={pagination.totalItems}
      emptyState={
        <EmptyState
          title="No payments recorded"
          description={isFiltered ? 'Clear filters to see other payments.' : 'Completed payments will appear here.'}
          icon={<Icon icon="info" />}
          isCompact
        />
      }
    />
    <TablePaginationFooter
      page={pagination.page}
      pageSize={pagination.pageSize}
      totalItems={pagination.totalItems}
      onPageChange={pagination.setPage}
      onPageSizeChange={pagination.setPageSize}
      label="All-period payment history pagination"
    />

    <Dialog isOpen={!!receiptPayment} onOpenChange={(open) => { if (!open) setReceiptPayment(null); }} purpose="info" width={580}>
      <Layout
        header={
          <DialogHeader
            title={receiptPayment ? `Payment Receipt · ${receiptPayment.receiptCode}` : 'Payment Receipt'}
            onOpenChange={(open) => { if (!open) setReceiptPayment(null); }}
          />
        }
        content={
          <LayoutContent>
            {receiptPayment && (
              <VStack gap={3}>
                <VStack gap={0.5}>
                  <Text type="supporting">Invoice #</Text>
                  <CopyableId value={receiptPayment.invoiceNumber} label="Invoice Number" />
                </VStack>
                <Divider />
                <MetadataList columns={2}>
                  <MetadataListItem label="Receipt Code">{receiptPayment.receiptCode}</MetadataListItem>
                  <MetadataListItem label="Status">{receiptPayment.isReversed ? 'REVERSED' : 'PAID'}</MetadataListItem>
                  <MetadataListItem label="Account ID">{record.accountId}</MetadataListItem>
                  <MetadataListItem label="Customer">{record.customerName}</MetadataListItem>
                  <MetadataListItem label="Amount">{formatUsd(receiptPayment.amount)}</MetadataListItem>
                  <MetadataListItem label="Method">{methodLabel(receiptPayment.method, receiptPayment.channel)}</MetadataListItem>
                  <MetadataListItem label="Channel">{channelLabel(receiptPayment.channel)}</MetadataListItem>
                  <MetadataListItem
                    label={
                      receiptPayment.method === 'PayPal' || receiptPayment.reference?.startsWith('PP-')
                        ? 'PayPal Transaction ID'
                        : 'Reference'
                    }
                  >
                    {receiptPayment.reference ? (
                      <CopyableId value={receiptPayment.reference} label="Payment Reference" />
                    ) : (
                      '—'
                    )}
                  </MetadataListItem>
                  <MetadataListItem label="Recorded By">{receiptPayment.paidByDisplayName || receiptPayment.paidByUsername || '—'}</MetadataListItem>
                  {receiptPayment.channel !== 'CustomerPortal' && (
                    <MetadataListItem label="Retail Outlet">{receiptPayment.retailShopName || '—'}</MetadataListItem>
                  )}
                  <MetadataListItem label="Paid At"><Timestamp value={receiptPayment.paidAt} format="date_time" /></MetadataListItem>
                </MetadataList>
                {receiptPayment.note && <Text type="supporting">Note: {receiptPayment.note}</Text>}
                {receiptPayment.isReversed && (
                  <Banner status="warning" container="section" collapsible={false} title="Transaction Reversed"
                    description={`Reversed by ${receiptPayment.reversedByUsername || 'staff'}. Reason: ${receiptPayment.reversalReason || '—'}`} />
                )}
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end" gap={2}>
              <Button variant="secondary" label="Close" onClick={() => setReceiptPayment(null)} />
              <Button variant="primary" label="Print Receipt" onClick={() => window.print()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>

    <Dialog isOpen={!!reversingPayment} onOpenChange={(open) => { if (!open && !reversing) setReversingPayment(null); }} purpose="form" width={460}>
      <Layout
        header={
          <DialogHeader
            title={reversingPayment ? `Reverse ${reversingPayment.receiptCode}` : 'Reverse Payment'}
            onOpenChange={(open) => { if (!open && !reversing) setReversingPayment(null); }}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={3}>
              <Text>Reversing this payment keeps the original record for audit and restores {reversingPayment ? formatUsd(reversingPayment.amount) : '$0.00'} back to invoice debt.</Text>
              <ApiErrorBanner title="Reversal failed" error={reversalError} onDismiss={() => setReversalError(null)} />
              <TextArea
                label="Reversal Reason (required)"
                value={reversalReason}
                onChange={setReversalReason}
                placeholder="e.g., Duplicate teller entry, bounced cheque, incorrect amount..."
                isRequired
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end" gap={2}>
              <Button variant="secondary" label="Cancel" isDisabled={reversing} onClick={() => setReversingPayment(null)} />
              <Button variant="primary" label="Confirm Reversal" isLoading={reversing} onClick={handleConfirmReverse} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  </VStack>;
}
