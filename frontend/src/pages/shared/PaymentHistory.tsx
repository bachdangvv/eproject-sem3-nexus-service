import { useMemo, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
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
import { ApiErrorBanner, formatUsd } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { reversePayment } from '../../services/billingApi';
import { ApiError, type BillingView, type PaymentItemView } from '../../types/nexus';

type PaymentRow = PaymentItemView & Record<string, unknown>;
const channelLabel = (channel: string) => ({
  CityOffice: 'City Office', RetailOutlet: 'Retail Outlet', CustomerPortal: 'Customer Online', Advance: 'Advance Credit',
}[channel] ?? channel);

export interface PaymentHistoryProps {
  record: BillingView;
  canReverse?: boolean;
  onReverseSuccess?: (updated: BillingView) => void;
}

/** Read persisted account payments across every billing period. Never turn invoice totals into synthetic receipts. */
export function PaymentHistory({ record, canReverse = false, onReverseSuccess }: PaymentHistoryProps) {
  const toast = useToast();
  const [invoice, setInvoice] = useState('ALL');
  const [channel, setChannel] = useState('ALL');
  const [search, setSearch] = useState('');
  const [receiptPayment, setReceiptPayment] = useState<PaymentItemView | null>(null);
  const [reversingPayment, setReversingPayment] = useState<PaymentItemView | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);

  const payments = useMemo(() => record.payments ?? [], [record.payments]);
  const activePayments = useMemo(() => payments.filter(p => !p.isReversed), [payments]);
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
    if (!reversingPayment) return;
    if (!reversalReason.trim()) {
      setReversalError('Enter a clear reason for reversing this payment.');
      return;
    }
    setReversing(true);
    setReversalError(null);
    try {
      const updated = await reversePayment(reversingPayment.id, reversalReason.trim());
      toast({
        body: `Reversed ${reversingPayment.receiptCode} (${formatUsd(reversingPayment.amount)}) and updated invoice balance.`,
      });
      setReversingPayment(null);
      setReversalReason('');
      onReverseSuccess?.(updated);
    } catch (error) {
      setReversalError(error instanceof ApiError ? error.message : 'Unable to reverse payment.');
    } finally {
      setReversing(false);
    }
  }

  const columns: TableColumn<PaymentRow>[] = [
    { key: 'receiptCode', header: 'Payment & Invoice', width: proportional(1.4, { minWidth: 175 }), renderCell: p => <VStack gap={1}>
      <HStack gap={1.5} vAlign="center" wrap="wrap">
        <Text weight="semibold">{p.receiptCode}</Text>
        {p.isReversed && <Token size="sm" color="red" label="Reversed" />}
      </HStack>
      <Text type="supporting">{p.invoiceNumber}</Text>
      <Text type="supporting">{p.invoiceStatus === 'RolledOver' ? 'Rolled over' : p.invoiceStatus}</Text>
      <Timestamp value={p.paidAt} format="date_time" timezoneID="UTC" isTimezoneShown />
    </VStack> },
    { key: 'amount', header: 'Amount', width: pixel(105), align: 'end', renderCell: p => <VStack gap={0.5} hAlign="end">
      <Text weight="semibold" hasTabularNumbers>{formatUsd(p.amount)}</Text>
      {p.method && <Text type="supporting">{p.method}</Text>}
    </VStack> },
    { key: 'details', header: 'Channel & Details', width: proportional(1.8, { minWidth: 200 }), renderCell: p => <VStack gap={1}>
      <Text weight="semibold">{channelLabel(p.channel)}</Text>
      <Text>{p.paidByDisplayName || p.paidByUsername || 'Not recorded'}</Text>
      {p.paidByDisplayName && p.paidByUsername && <Text type="supporting">{p.paidByUsername}</Text>}
      <Text type="supporting">{p.retailShopName || (p.retailShopId ? `Outlet #${p.retailShopId}` : 'No outlet recorded')}</Text>
      {p.reference && <Text type="supporting">Ref: {p.reference}</Text>}
      <Text type="supporting">{p.note || 'Reference / note not recorded'}</Text>
      {p.isReversed && (
        <Text type="supporting">
          Reversed by {p.reversedByUsername || 'staff'}{p.reversalReason ? ` — ${p.reversalReason}` : ''}
        </Text>
      )}
    </VStack> },
    { key: 'actions', header: 'Actions', width: pixel(155), align: 'end', renderCell: p => {
      const isReversible =
        canReverse &&
        !p.isReversed &&
        p.channel !== 'Advance' &&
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
    } },
  ];

  return <VStack gap={3}>
    <Heading level={4}>Payment History</Heading>
    <Text type="supporting">All billing periods for {record.accountId}, including payments on paid and rolled-over invoices. Security deposit and advance cash receipts/refunds are in their separate ledgers. Advance Credit here is the amount applied to a bill.</Text>
    {!!record.paymentHistoryGaps?.length && <Banner status="warning" container="section" collapsible={false}
      title="Payment records need reconciliation" description="Some invoices have a paid amount that differs from their saved payment records. The totals below include saved transactions only. Verify original receipts; no missing payment has been assumed." />}
    {record.paymentHistoryGaps?.map(g => <Text key={g.invoiceId} type="supporting">{g.invoiceNumber}: invoice paid {formatUsd(g.recordedPaidAmount)}, saved payments {formatUsd(g.recordedPaymentTotal)}.</Text>)}
    <MetadataList columns={3}>
      <MetadataListItem label="Active payments to date">{formatUsd(totalActive(activePayments))}</MetadataListItem>
      <MetadataListItem label="Direct payments to date">{formatUsd(totalActive(activePayments.filter(p => p.channel !== 'Advance')))}</MetadataListItem>
      <MetadataListItem label="Advance applied to date">{formatUsd(totalActive(activePayments.filter(p => p.channel === 'Advance')))}</MetadataListItem>
    </MetadataList>
    <HStack gap={3} vAlign="end" wrap="wrap">
      <Selector label="Invoice" value={invoice} onChange={value => { pagination.setPage(1); setInvoice(value); }} options={[
        { value: 'ALL', label: 'All billing periods' },
        ...(record.invoices ?? []).map(i => ({ value: String(i.id), label: i.invoiceNumber })),
      ]} />
      <Selector label="Channel" value={channel} onChange={value => { pagination.setPage(1); setChannel(value); }} options={[
        { value: 'ALL', label: 'All channels' },
        ...Array.from(new Set(payments.map(p => p.channel))).sort().map(c => ({ value: c, label: channelLabel(c) })),
      ]} />
      <TextInput
        type="search"
        label="Search Payments"
        placeholder="Receipt, invoice, reference, note..."
        startIcon={<Icon icon="search" />}
        hasClear
        width={260}
        value={search}
        onChange={value => { pagination.setPage(1); setSearch(value); }}
      />
    </HStack>
    {selectedInvoice && <Text>Selected invoice: paid {formatUsd(selectedInvoice.paidAmount)} · due {formatUsd(selectedInvoice.dueAmount)} · {selectedInvoice.status}. A rolled-over invoice carries its unpaid debt into the next bill; its original payments remain here.</Text>}
    <Text>{rows.length} matching payments · {formatUsd(totalActive(rows))} active in this selection</Text>
    <Text type="supporting">PAY codes identify saved transactions inside Nexus. They do not verify an external bank or payment gateway receipt. Missing historical details are shown as not recorded.</Text>
    <Table<PaymentRow> aria-label="All-period payment history" density="compact" dividers="rows" hasHover columns={columns} data={pagination.paginatedItems}
      idKey="id" rowIndexStart={pagination.rowIndexStart} rowCount={pagination.totalItems}
      emptyState={<EmptyState title="No matching payments" description="Only saved payment transactions appear here. Clear filters to see other billing periods." icon={<Icon icon="info" />} isCompact />} />
    <TablePaginationFooter page={pagination.page} pageSize={pagination.pageSize} totalItems={pagination.totalItems}
      onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize} label="All-period payment history pagination" />

    <Dialog isOpen={!!receiptPayment} onOpenChange={(open) => { if (!open) setReceiptPayment(null); }} purpose="info" width={540}>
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
                <Text type="supporting">Nexus Communication System — Official Internal Payment Receipt</Text>
                <MetadataList columns={2}>
                  <MetadataListItem label="Receipt Code">{receiptPayment.receiptCode}</MetadataListItem>
                  <MetadataListItem label="Status">{receiptPayment.isReversed ? 'REVERSED' : 'RECORDED'}</MetadataListItem>
                  <MetadataListItem label="Account ID">{record.accountId}</MetadataListItem>
                  <MetadataListItem label="Customer">{record.customerName}</MetadataListItem>
                  <MetadataListItem label="Invoice Number">{receiptPayment.invoiceNumber}</MetadataListItem>
                  <MetadataListItem label="Amount">{formatUsd(receiptPayment.amount)}</MetadataListItem>
                  <MetadataListItem label="Method">{receiptPayment.method || 'Cash'}</MetadataListItem>
                  <MetadataListItem label="Channel">{channelLabel(receiptPayment.channel)}</MetadataListItem>
                  <MetadataListItem label="Reference">{receiptPayment.reference || '—'}</MetadataListItem>
                  <MetadataListItem label="Recorded By">{receiptPayment.paidByDisplayName || receiptPayment.paidByUsername || '—'}</MetadataListItem>
                  <MetadataListItem label="Retail Outlet">{receiptPayment.retailShopName || '—'}</MetadataListItem>
                  <MetadataListItem label="Paid At (UTC)"><Timestamp value={receiptPayment.paidAt} format="date_time" timezoneID="UTC" isTimezoneShown /></MetadataListItem>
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
