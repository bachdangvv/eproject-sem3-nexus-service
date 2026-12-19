import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, CopyableId, formatUsd, ServerTruncationBanner, StatusLabel } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { apiRequest, getCollectionTotalCount } from '../../services/apiClient';
import { generateOperationId } from '../../services/paymentRetry';
import type { AdvanceView, UserRole } from '../../types/nexus';

type Action = 'Collection' | 'Allocation' | 'Refund';
type AdvanceRow = AdvanceView & Record<string, unknown> & { id: string };
const ADVANCE_COLLECTIBLE_STATUSES = new Set([
  'Feasible',
  'PendingFinalBilling',
  'ReadyForInstallation',
  'InstallationSubmitted',
  'Connected',
]);
const STATUS_LABELS: Record<string, string> = {
  NotConfigured: 'Not configured', NotRequired: 'No advance requested', Waived: 'Advance waived',
  Uncollected: 'Advance quoted', PartiallyCollected: 'Partially received', Available: 'Credit available',
  FullyAllocated: 'Fully applied', RefundPending: 'Refund pending', Refunded: 'Refunded',
  Closed: 'Closed',
};

function advanceStatusVariant(status: string): 'success' | 'warning' | 'error' | 'accent' | 'neutral' {
  if (status === 'Uncollected' || status === 'PartiallyCollected' || status === 'RefundPending') return 'warning';
  if (status === 'Available' || status === 'FullyAllocated' || status === 'Refunded' || status === 'Waived') return 'success';
  return 'neutral';
}

function getAdvanceActions(
  record: AdvanceView,
  role: UserRole,
): Array<{ value: Action; label: string; shortLabel: string }> {
  const result: Array<{ value: Action; label: string; shortLabel: string }> = [];
  const closed =
    record.orderStatus === 'Cancelled' ||
    record.orderStatus === 'NotFeasible' ||
    record.connectionStatus === 'PermanentlyInactive';
  if (
    (role === 'Retail' || role === 'Billing') &&
    record.perConnectionAmount != null &&
    !closed &&
    ADVANCE_COLLECTIBLE_STATUSES.has(record.orderStatus) &&
    record.remainingToCollect > 0
  ) {
    result.push({ value: 'Collection', label: 'Record advance receipt', shortLabel: 'Collect' });
  }
  if (role === 'Billing' && record.availableAmount > 0 && record.openInvoices.length > 0) {
    result.push({ value: 'Allocation', label: 'Apply advance to invoice', shortLabel: 'Apply' });
  }
  if (role === 'Billing' && record.refundableAmount > 0) {
    result.push({ value: 'Refund', label: 'Record unused advance refund', shortLabel: 'Refund' });
  }
  return result;
}

function advancePriority(record: AdvanceView, role: UserRole): number {
  const actions = getAdvanceActions(record, role);
  if (actions.some(a => a.value === 'Refund')) return 0;
  if (actions.some(a => a.value === 'Allocation')) return 1;
  if (actions.some(a => a.value === 'Collection')) return 2;
  if (record.availableAmount > 0 || record.receivedAmount > 0) return 3;
  return 4;
}

function defaultAdvanceReference(record: AdvanceView, act: Action): string {
  const seq = String(record.transactions.length + 1).padStart(2, '0');
  const prefix = act === 'Collection' ? 'ADV' : act === 'Allocation' ? 'AAL' : 'ARF';
  return `${prefix}-${record.orderId}-${seq}`;
}

function defaultAdvanceNote(act: Action, method: string, invoiceNumber?: string): string {
  if (act === 'Collection') return `Advance receipt collected (${method})`;
  if (act === 'Allocation') return invoiceNumber ? `Advance credit applied to invoice ${invoiceNumber}` : 'Advance credit applied to invoice';
  return `Unused advance refund disbursed (${method})`;
}

/** Advance cash and invoice allocation share a retry identity; quotes and waivers are never credit. */
export function AdvancesSection({ role, refreshTrigger = 0, onChanged }: {
  role: UserRole; refreshTrigger?: number; onChanged?: () => void;
}) {
  const customer = role === 'Customer';
  const hasQueueActions = role === 'Billing' || role === 'Retail';
  const [records, setRecords] = useState<AdvanceView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [selected, setSelected] = useState('');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>('all');
  const [query, setQuery] = useState('');
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action>('Collection');
  const [amount, setAmount] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [isActionOpen, setIsActionOpen] = useState(false);
  const posting = useRef(false);
  const operation = useRef<{ signature: string; id: string } | null>(null);
  const sequence = useRef(0);
  const load = useCallback(async (q = '') => {
    const ticket = ++sequence.current;
    setLoading(true); setError(null);
    try {
      const data = await apiRequest<AdvanceView[]>(customer ? '/customer/advances' : `/advances?q=${encodeURIComponent(q.trim())}`);
      if (ticket === sequence.current) {
        setRecords(data);
        setServerTotal(getCollectionTotalCount(data));
      }
    } catch (err) { if (ticket === sequence.current) setError(err instanceof Error ? err.message : 'Could not load advances.'); }
    finally { if (ticket === sequence.current) setLoading(false); }
  }, [customer]);
  const cancelLoad = useCallback(() => { sequence.current++; }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) void load(queryRef.current); });
    return () => { cancelled = true; cancelLoad(); };
  }, [load, refreshTrigger, cancelLoad]);

  const sortedRecords = useMemo(
    () => [...records].sort((a, b) => advancePriority(a, role) - advancePriority(b, role)),
    [records, role],
  );
  const pendingCount = useMemo(
    () => sortedRecords.filter(r => getAdvanceActions(r, role).length > 0).length,
    [sortedRecords, role],
  );
  const visibleRecords = useMemo(
    () => (hasQueueActions && queueFilter === 'pending' ? sortedRecords.filter(r => getAdvanceActions(r, role).length > 0) : sortedRecords),
    [hasQueueActions, queueFilter, sortedRecords, role],
  );
  const { page, pageSize, totalItems, rowIndexStart, setPage, setPageSize, paginatedItems } = useClientPagination(visibleRecords, {
    defaultPageSize: 10,
    resetKey: queueFilter,
  });
  const rows: AdvanceRow[] = useMemo(
    () => paginatedItems.map(r => ({ ...r, id: r.orderId })),
    [paginatedItems],
  );

  const record = records.find(r => r.orderId === selected);
  const actions = useMemo(
    () => (record ? getAdvanceActions(record, role) : []),
    [record, role],
  );
  const activeAction = actions.some(a => a.value === action) ? action : actions[0]?.value;

  const submit = async () => {
    if (!record || !activeAction || posting.current) return;
    const value = Number(amount);
    const selectedInvoice = record.openInvoices.find(i => String(i.id) === invoiceId);
    if (!amount.trim() || !Number.isFinite(value) || value <= 0 ||
        (activeAction === 'Allocation' && !selectedInvoice)) {
      setError('Enter a positive amount and select an open invoice for allocation.');
      return;
    }
    const resolvedRef = reference.trim() || defaultAdvanceReference(record, activeAction);
    const resolvedNote = note.trim() || defaultAdvanceNote(activeAction, method, selectedInvoice?.number);
    const payload = { amount: value, reference: resolvedRef, note: resolvedNote,
      ...(activeAction === 'Allocation' ? { invoiceId: Number(invoiceId) } : { method }) };
    const signature = JSON.stringify({ order: record.orderId, action: activeAction, payload });
    if (operation.current?.signature !== signature) operation.current = { signature, id: generateOperationId('adv') };
    const suffix = activeAction === 'Collection' ? 'collections' : activeAction === 'Allocation' ? 'allocations' : 'refunds';
    posting.current = true; setBusy(true); setError(null); setNotice(null);
    try {
      await apiRequest(`/advances/${record.orderId}/${suffix}`, {
        method: 'POST', body: JSON.stringify({ ...payload, operationId: operation.current.id }),
      });
      operation.current = null;
      setIsActionOpen(false);
      setNotice(`${activeAction} recorded for ${record.orderId}.`);
      setAmount(''); setReference(''); setNote('');
      if (onChanged) {
        onChanged();
      } else {
        await load(query);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Transaction not confirmed. Retry with the same details.'); }
    finally { posting.current = false; setBusy(false); }
  };

  const selectRecord = useCallback((orderId: string) => {
    setSelected(orderId);
    setInvoiceId('');
    setAmount('');
    setReference('');
    setNote('');
    setNotice(null);
    setIsActionOpen(false);
  }, []);

  const openActionDialogForRecord = useCallback((target: AdvanceView, nextAction: Action) => {
    setSelected(target.orderId);
    setAction(nextAction);
    setMethod('Cash');
    setError(null);
    setNotice(null);
    setNote('');
    if (nextAction === 'Allocation') {
      const firstInvoice = target.openInvoices[0];
      setInvoiceId(firstInvoice ? String(firstInvoice.id) : '');
      setAmount(firstInvoice ? Math.min(target.availableAmount, firstInvoice.dueAmount).toFixed(2) : target.availableAmount.toFixed(2));
    } else if (nextAction === 'Collection') {
      setInvoiceId('');
      setAmount(target.remainingToCollect.toFixed(2));
    } else {
      setInvoiceId('');
      setAmount(target.refundableAmount.toFixed(2));
    }
    setReference(defaultAdvanceReference(target, nextAction));
    setIsActionOpen(true);
  }, []);

  const handleSearch = () => {
    if (query.trim() && !customer) {
      setQueueFilter('all');
    }
    setPage(1);
    void load(query);
  };

  const activeActionLabel = actions.find(a => a.value === activeAction)?.label ?? 'Record advance';

  const columns: TableColumn<AdvanceRow>[] = [
    {
      key: 'orderId',
      header: 'Order ID',
      width: pixel(195),
      renderCell: (row) => <CopyableId value={row.orderId} label="Order ID" />,
    },
    {
      key: 'customerName',
      header: 'Customer',
      width: proportional(1.2, { minWidth: 140 }),
      renderCell: (row) => <Text weight="medium">{row.customerName}</Text>,
    },
    {
      key: 'status',
      header: 'Status',
      width: proportional(1.3, { minWidth: 155 }),
      renderCell: (row) => (
        <StatusLabel
          variant={advanceStatusVariant(row.status)}
          label={STATUS_LABELS[row.status] ?? row.status}
        />
      ),
    },
    {
      key: 'quotedAmount',
      header: 'Quoted',
      width: pixel(96),
      align: 'end',
      renderCell: (row) => (
        <Text hasTabularNumbers>
          {row.perConnectionAmount == null ? '—' : formatUsd(row.quotedAmount)}
        </Text>
      ),
    },
    {
      key: 'receivedAmount',
      header: 'Received',
      width: pixel(96),
      align: 'end',
      renderCell: (row) => <Text hasTabularNumbers>{formatUsd(row.receivedAmount)}</Text>,
    },
    {
      key: 'availableAmount',
      header: 'Available',
      width: pixel(100),
      align: 'end',
      renderCell: (row) => (
        <Text weight={row.availableAmount > 0 ? 'semibold' : undefined} hasTabularNumbers>
          {formatUsd(row.availableAmount)}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: customer ? pixel(115) : pixel(155),
      align: 'end',
      renderCell: (row) => {
        const rowActions = getAdvanceActions(row, role);
        const primaryAct = rowActions[0];
        if (!primaryAct) {
          return (
            <Button
              size="sm"
              variant={selected === row.orderId ? 'secondary' : 'ghost'}
              label={selected === row.orderId ? 'Viewing' : 'Details'}
              onClick={() => selectRecord(row.orderId)}
            />
          );
        }

        const secondaryActions = rowActions.slice(1);
        const moreItems: DropdownMenuOption[] = [
          ...secondaryActions.map(act => ({
            id: act.value,
            label: act.label,
            isDisabled: busy,
            onClick: () => openActionDialogForRecord(row, act.value),
          })),
          ...(secondaryActions.length > 0 ? [{ type: 'divider' as const }] : []),
          {
            id: 'details',
            label: selected === row.orderId ? 'Viewing Details' : 'View Details',
            onClick: () => selectRecord(row.orderId),
          },
        ];

        return (
          <HStack gap={1} hAlign="end" vAlign="center" wrap="nowrap">
            <Button
              size="sm"
              variant="primary"
              label={primaryAct.shortLabel}
              isDisabled={busy}
              onClick={() => openActionDialogForRecord(row, primaryAct.value)}
            />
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

  return (
    <>
      <Card padding={5}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <VStack gap={0.5}>
              <Heading level={2}>Advance Payments</Heading>
              <Text type="supporting">Optional prepayments are separate from security deposits. Only actual receipts create credit applied explicitly to issued invoices.</Text>
            </VStack>

            {hasQueueActions && (
              <SegmentedControl
                label="Advance queue filter"
                value={queueFilter}
                onChange={v => {
                  setQueueFilter(v as 'pending' | 'all');
                  setPage(1);
                }}
              >
                <SegmentedControlItem value="pending" label={`Action needed (${pendingCount})`} />
                <SegmentedControlItem value="all" label={`All (${records.length})`} />
              </SegmentedControl>
            )}
          </HStack>

          {!isActionOpen && <ApiErrorBanner title="Advance operation" error={error} onDismiss={() => setError(null)} />}
          {notice && <Text>{notice}</Text>}

          {!customer && (
            <HStack gap={2} vAlign="end" wrap="wrap">
              <TextInput
                type="search"
                label="Search advances"
                isLabelHidden
                placeholder="Find by Order ID, Account, customer or phone..."
                startIcon={<Icon icon="search" />}
                hasClear
                width={320}
                value={query}
                onChange={setQuery}
              />
              <Button label="Search" variant="secondary" isLoading={loading} isDisabled={busy || loading} onClick={handleSearch} />
            </HStack>
          )}

          {loading && <Text>Loading advance records…</Text>}
          {!loading && visibleRecords.length === 0 && (
            hasQueueActions && queueFilter === 'pending' && records.length > 0 ? (
              <Card variant="muted" padding={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <Text>No pending advance collections, invoice allocations, or refunds.</Text>
                  <Button size="sm" variant="secondary" label={`Show all (${records.length})`} onClick={() => setQueueFilter('all')} />
                </HStack>
              </Card>
            ) : (
              <Text>No matching advance records.</Text>
            )
          )}

          {!loading && visibleRecords.length > 0 && (
            <VStack gap={3}>
              <ServerTruncationBanner shown={records.length} total={serverTotal} entityLabel="advance records" />
              <Table<AdvanceRow>
                aria-label="Advance Payments"
                density="compact"
                dividers="rows"
                hasHover
                idKey="id"
                columns={columns}
                data={rows}
                rowIndexStart={rowIndexStart}
                rowCount={totalItems}
              />
              <TablePaginationFooter
                page={page}
                pageSize={pageSize}
                totalItems={totalItems}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                label="Advance payments pagination"
              />
            </VStack>
          )}

          {record && (() => {
            const showFullLedger =
              (record.perConnectionAmount != null && record.perConnectionAmount > 0) ||
              record.receivedAmount > 0 ||
              record.transactions.length > 0;
            if (!showFullLedger) {
              return (
                <Card variant="muted" padding={4}>
                  <VStack gap={1.5}>
                    <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                      <VStack gap={0.5}>
                        <Heading level={3}>{`Order ${record.orderId} · ${record.customerName}`}</Heading>
                        <Text type="supporting">{STATUS_LABELS[record.status] ?? record.status} · Account: {record.accountId ?? 'Not activated'}</Text>
                      </VStack>
                      <Button size="sm" variant="ghost" label="Close" onClick={() => setSelected('')} />
                    </HStack>
                    <Text type="supporting">
                      {record.perConnectionAmount == null
                        ? 'No advance policy was configured for this plan at order confirmation. Admins can set "Advance / Line (USD)" in Admin → Plans for future orders; security deposits and regular invoices remain unaffected.'
                        : 'This plan explicitly sets $0.00 advance per line, so no optional prepayment applies to this order.'}
                    </Text>
                  </VStack>
                </Card>
              );
            }
            return (
              <Card variant="muted" padding={4}>
                <VStack gap={4}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                    <VStack gap={0.5}>
                      <Heading level={3}>{`Order ${record.orderId} · ${record.customerName}`}</Heading>
                      <Text type="supporting">{STATUS_LABELS[record.status] ?? record.status}</Text>
                    </VStack>
                    <HStack gap={2} wrap="wrap">
                      {actions.map((act, idx) => (
                        <Button
                          key={act.value}
                          size="sm"
                          variant={idx === 0 ? 'primary' : 'secondary'}
                          label={act.label}
                          isDisabled={busy}
                          onClick={() => openActionDialogForRecord(record, act.value)}
                        />
                      ))}
                      <Button size="sm" variant="ghost" label="Close" onClick={() => setSelected('')} />
                    </HStack>
                  </HStack>

                  <MetadataList columns={3}>
                    <MetadataListItem label="Account">{record.accountId ?? 'Not activated'}</MetadataListItem>
                    <MetadataListItem label="Advance per line at confirmation">{record.perConnectionAmount == null ? 'Not configured' : formatUsd(record.perConnectionAmount)}</MetadataListItem>
                    <MetadataListItem label="Gross advance quote">{formatUsd(record.grossAmount)}</MetadataListItem>
                    <MetadataListItem label={`Bulk waiver (${record.discountPercent}%)`}>{formatUsd(record.grossAmount - record.quotedAmount)}</MetadataListItem>
                    <MetadataListItem label="Optional advance quote">{formatUsd(record.quotedAmount)}</MetadataListItem>
                    <MetadataListItem label="Actually received">{formatUsd(record.receivedAmount)}</MetadataListItem>
                    <MetadataListItem label="Applied to invoices">{formatUsd(record.allocatedAmount)}</MetadataListItem>
                    <MetadataListItem label="Already refunded">{formatUsd(record.refundedAmount)}</MetadataListItem>
                    <MetadataListItem label="Unused credit">{formatUsd(record.availableAmount)}</MetadataListItem>
                  </MetadataList>
                  {record.refundableAmount > 0 && <Text>Unused advance refundable: {formatUsd(record.refundableAmount)}. Any invoice settlement is an explicit Billing allocation, separate from this refund.</Text>}

                  <Heading level={3}>Advance history</Heading>
                  {record.transactions.length === 0 && <Text>No advance money has been recorded.</Text>}
                  {record.transactions.map(t => (
                    <Card key={t.id} padding={3}>
                      <VStack gap={1}>
                        <Text weight="semibold">{t.kind} · {formatUsd(t.amount)} · {t.reference}</Text>
                        <Text>{t.method} · {t.actor}{t.retailShopId ? ` · Retail shop #${t.retailShopId}` : ''} · {new Date(t.at).toLocaleString()}</Text>
                        <Text>{t.note}</Text>
                        <Text type="supporting">Unused credit after record: {formatUsd(t.availableAfter)}{t.invoiceId ? ` · Invoice #${t.invoiceId} · Payment #${t.paymentId}` : ''}</Text>
                      </VStack>
                    </Card>
                  ))}
                </VStack>
              </Card>
            );
          })()}
        </VStack>
      </Card>

      <Dialog
        isOpen={isActionOpen && Boolean(record) && actions.length > 0}
        onOpenChange={(open) => {
          if (!busy) setIsActionOpen(open);
        }}
        purpose="form"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={activeActionLabel}
              subtitle={record ? `Order ${record.orderId} · ${record.customerName}` : undefined}
              onOpenChange={(open) => {
                if (!busy) setIsActionOpen(open);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner title="Advance operation" error={error} onDismiss={() => setError(null)} />
                <form id="advance-action-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
                  <FormLayout>
                    {activeAction === 'Allocation' ? (
                      <>
                        <Selector
                          label="Invoice to settle with advance"
                          value={invoiceId}
                          isDisabled={busy}
                          options={record?.openInvoices.map(i => ({ value: String(i.id), label: `${i.number} · ${formatUsd(i.dueAmount)} due` })) ?? []}
                          onChange={(value) => {
                            setInvoiceId(value);
                            if (record) {
                              const inv = record.openInvoices.find(i => String(i.id) === value);
                              if (inv) setAmount(Math.min(record.availableAmount, inv.dueAmount).toFixed(2));
                            }
                          }}
                        />
                        <Grid columns={2} gap={3}>
                          <TextInput label="Amount USD" value={amount} onChange={setAmount} isDisabled={busy} isRequired />
                          <TextInput
                            label="Reference"
                            value={reference}
                            onChange={setReference}
                            placeholder={record ? `e.g. ${defaultAdvanceReference(record, 'Allocation')}` : undefined}
                            isDisabled={busy}
                          />
                        </Grid>
                      </>
                    ) : (
                      <>
                        <Grid columns={2} gap={3}>
                          <TextInput label="Amount USD" value={amount} onChange={setAmount} isDisabled={busy} isRequired />
                          <Selector
                            label="Payment method"
                            value={method}
                            isDisabled={busy}
                            options={[
                              { value: 'Cash', label: 'Cash' },
                              { value: 'BankTransfer', label: 'Bank transfer' },
                              { value: 'Cheque', label: 'Cheque' },
                            ]}
                            onChange={setMethod}
                          />
                        </Grid>
                        <TextInput
                          label="Receipt reference"
                          value={reference}
                          onChange={setReference}
                          placeholder={record && activeAction ? `e.g. ${defaultAdvanceReference(record, activeAction)} or bank txn ID` : undefined}
                          isDisabled={busy}
                        />
                      </>
                    )}
                    <TextInput
                      label="Note (optional)"
                      value={note}
                      onChange={setNote}
                      placeholder="Optional — defaults automatically if left blank"
                      isDisabled={busy}
                    />
                  </FormLayout>
                </form>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="ghost" label="Cancel" isDisabled={busy} onClick={() => setIsActionOpen(false)} />
                <Button type="submit" form="advance-action-form" variant="primary" label={activeActionLabel} isLoading={busy} isDisabled={busy || loading} />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
