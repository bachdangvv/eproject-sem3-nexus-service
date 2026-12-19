/* oxlint-disable react/only-export-components */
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
import type { DepositView, UserRole } from '../../types/nexus';

type Action = 'Collection' | 'Refund' | 'Reconciliation' | 'Cancel';
type DepositRow = DepositView & Record<string, unknown> & { id: string };

const STATUS_LABELS: Record<string, string> = {
  Uncollected: 'Awaiting deposit', PartiallyCollected: 'Partially collected', Collected: 'Collected',
  Waived: 'Deposit waived', RefundPending: 'Refund pending', Refunded: 'Refunded',
  Closed: 'Closed with no held deposit', NeedsReconciliation: 'Legacy evidence needs reconciliation',
};

function depositStatusVariant(status: string): 'success' | 'warning' | 'error' | 'accent' | 'neutral' {
  if (status === 'NeedsReconciliation') return 'error';
  if (status === 'Uncollected' || status === 'PartiallyCollected' || status === 'RefundPending') return 'warning';
  if (status === 'Collected' || status === 'Refunded' || status === 'Waived') return 'success';
  return 'neutral';
}

export function needsDepositAction(record: DepositView, role: UserRole): boolean {
  const canCollect =
    role === 'Billing' &&
    !record.needsReconciliation &&
    record.orderStatus === 'Feasible' &&
    !record.accountId &&
    record.remainingToCollect > 0;
  const canRefundOrReconcile =
    role === 'Billing' && (record.refundableAmount > 0 || record.needsReconciliation);
  return canCollect || canRefundOrReconcile;
}

function getDepositActions(record: DepositView, role: UserRole): Array<{ value: Action; label: string }> {
  const result: Array<{ value: Action; label: string }> = [];
  if (role === 'Billing' && !record.needsReconciliation &&
      record.orderStatus === 'Feasible' && !record.accountId && record.remainingToCollect > 0)
    result.push({ value: 'Collection', label: 'Record deposit receipt' });
  if (role === 'Billing' && record.refundableAmount > 0)
    result.push({ value: 'Refund', label: 'Record deposit refund' });
  if (role === 'Billing' && record.needsReconciliation)
    result.push({ value: 'Reconciliation', label: 'Reconcile legacy evidence' });
  if (role === 'Retail' && !record.accountId && record.orderStatus !== 'Cancelled')
    result.push({ value: 'Cancel', label: 'Cancel this order' });
  return result;
}

function depositPriority(record: DepositView): number {
  if (record.needsReconciliation) return 0;
  if (record.refundableAmount > 0) return 1;
  if (record.orderStatus === 'Feasible' && !record.accountId && record.remainingToCollect > 0) return 2;
  return 3;
}

function defaultDepositReference(record: DepositView, act: Action): string {
  const seq = String(record.transactions.length + 1).padStart(2, '0');
  const prefix = act === 'Collection' ? 'DEP' : act === 'Refund' ? 'DRF' : 'DRC';
  return `${prefix}-${record.orderId}-${seq}`;
}

function defaultDepositNote(act: Action, method: string): string {
  if (act === 'Collection') return `Deposit receipt collected (${method})`;
  if (act === 'Refund') return `Deposit refund disbursed (${method})`;
  if (act === 'Reconciliation') return 'Historical deposit evidence reconciled';
  return '';
}

/** Order deposit receipts and disbursements. A retry keeps its operation ID until the payload changes. */
export function DepositsSection({ role, refreshTrigger = 0, onChanged }: {
  role: UserRole;
  refreshTrigger?: number;
  onChanged?: () => void;
}) {
  const customer = role === 'Customer';
  const hasQueueActions = role === 'Billing';
  const [records, setRecords] = useState<DepositView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [selected, setSelected] = useState('');
  const [queueFilter, setQueueFilter] = useState<'pending' | 'all'>(hasQueueActions ? 'pending' : 'all');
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
  const [refunded, setRefunded] = useState('0');
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [isActionOpen, setIsActionOpen] = useState(false);
  const posting = useRef(false);
  const operation = useRef<{ signature: string; id: string } | null>(null);
  const sequence = useRef(0);
  const load = useCallback(async (q = '') => {
    const ticket = ++sequence.current;
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<DepositView[]>(customer ? '/customer/deposits' : `/deposits?q=${encodeURIComponent(q.trim())}`);
      if (ticket === sequence.current) {
        setRecords(data);
        setServerTotal(getCollectionTotalCount(data));
      }
    } catch (err) {
      if (ticket === sequence.current) setError(err instanceof Error ? err.message : 'Could not load deposits.');
    } finally { if (ticket === sequence.current) setLoading(false); }
  }, [customer]);
  const cancelLoad = useCallback(() => { sequence.current++; }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) void load(queryRef.current); });
    return () => { cancelled = true; cancelLoad(); };
  }, [load, refreshTrigger, cancelLoad]);

  const sortedRecords = useMemo(
    () => [...records].sort((a, b) => depositPriority(a) - depositPriority(b)),
    [records],
  );
  const pendingCount = useMemo(
    () => sortedRecords.filter(r => needsDepositAction(r, role)).length,
    [sortedRecords, role],
  );
  const visibleRecords = useMemo(
    () => (hasQueueActions && queueFilter === 'pending' ? sortedRecords.filter(r => needsDepositAction(r, role)) : sortedRecords),
    [hasQueueActions, queueFilter, sortedRecords, role],
  );
  const { page, pageSize, totalItems, rowIndexStart, setPage, setPageSize, paginatedItems } = useClientPagination(visibleRecords, {
    defaultPageSize: 10,
    resetKey: queueFilter,
  });
  const rows: DepositRow[] = useMemo(
    () => paginatedItems.map(r => ({ ...r, id: r.orderId })),
    [paginatedItems],
  );

  const record = records.find(r => r.orderId === selected);
  const actions = useMemo(
    () => (record ? getDepositActions(record, role) : []),
    [record, role],
  );
  const activeAction = actions.some(a => a.value === action) ? action : actions[0]?.value;

  const submit = async () => {
    if (!record || !activeAction || posting.current) return;
    const value = Number(amount);
    const returned = Number(refunded);
    const resolvedRef = activeAction === 'Cancel' ? '' : (reference.trim() || defaultDepositReference(record, activeAction));
    const resolvedNote = activeAction === 'Cancel' ? note.trim() : (note.trim() || defaultDepositNote(activeAction, method));
    if (activeAction === 'Cancel' && !resolvedNote) {
      setError('Enter a cancellation reason.');
      return;
    }
    if (activeAction !== 'Cancel' && (!amount.trim() || !Number.isFinite(value) || value < 0 ||
        (activeAction !== 'Reconciliation' && value === 0))) {
      setError('Enter a valid positive amount.');
      return;
    }
    if (activeAction === 'Reconciliation' && (!refunded.trim() || !Number.isFinite(returned) || returned < 0)) {
      setError('Enter valid non-negative collected and refunded totals.');
      return;
    }
    const payload = activeAction === 'Cancel' ? { reason: resolvedNote } : activeAction === 'Reconciliation'
      ? { collectedAmount: value, refundedAmount: returned, reference: resolvedRef, note: resolvedNote }
      : { amount: value, method, reference: resolvedRef, note: resolvedNote };
    const signature = JSON.stringify({ order: record.orderId, action: activeAction, payload });
    if (operation.current?.signature !== signature) operation.current = { signature, id: generateOperationId('dep') };
    const suffix = activeAction === 'Collection' ? 'collections' : activeAction === 'Refund' ? 'refunds' : 'reconcile';
    posting.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(activeAction === 'Cancel' ? `/orders/${record.orderId}/cancel` : `/deposits/${record.orderId}/${suffix}`, {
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
    } catch (err) { setError(err instanceof Error ? err.message : 'The transaction was not confirmed. Retry with the same details.'); }
    finally { posting.current = false; setBusy(false); }
  };

  const selectRecord = useCallback((orderId: string) => {
    setSelected(orderId);
    setAmount('');
    setReference('');
    setNote('');
    setNotice(null);
    setIsActionOpen(false);
  }, []);

  const openActionDialogForRecord = useCallback((target: DepositView, nextAction: Action) => {
    setSelected(target.orderId);
    setAction(nextAction);
    setMethod('Cash');
    setError(null);
    setNotice(null);
    setNote('');
    const prefilledAmount = nextAction === 'Collection'
      ? target.remainingToCollect.toFixed(2)
      : nextAction === 'Refund'
        ? target.refundableAmount.toFixed(2)
        : nextAction === 'Reconciliation'
          ? target.collectedAmount.toFixed(2)
          : '';
    setAmount(prefilledAmount);
    setRefunded(target.refundedAmount.toFixed(2));
    setReference(nextAction !== 'Cancel' ? defaultDepositReference(target, nextAction) : '');
    setIsActionOpen(true);
  }, []);

  const handleSearch = () => {
    if (query.trim() && !customer) {
      setQueueFilter('all');
    }
    setPage(1);
    void load(query);
  };

  const activeActionLabel = actions.find(a => a.value === activeAction)?.label ?? 'Deposit Action';

  const columns: TableColumn<DepositRow>[] = [
    {
      key: 'orderId',
      header: 'Order ID',
      width: pixel(195),
      renderCell: (row) => <CopyableId value={row.orderId} label="Order ID" />,
    },
    {
      key: 'customerName',
      header: 'Customer',
      width: proportional(1.3, { minWidth: 140 }),
      renderCell: (row) => <Text weight="medium">{row.customerName}</Text>,
    },
    {
      key: 'status',
      header: 'Status',
      width: proportional(1.3, { minWidth: 155 }),
      renderCell: (row) => (
        <StatusLabel
          variant={depositStatusVariant(row.status)}
          label={STATUS_LABELS[row.status] ?? row.status}
        />
      ),
    },
    {
      key: 'requiredAmount',
      header: 'Required',
      width: pixel(100),
      align: 'end',
      renderCell: (row) => <Text hasTabularNumbers>{formatUsd(row.requiredAmount)}</Text>,
    },
    {
      key: 'collectedAmount',
      header: 'Collected',
      width: pixel(100),
      align: 'end',
      renderCell: (row) => <Text hasTabularNumbers>{formatUsd(row.collectedAmount)}</Text>,
    },
    {
      key: 'actionSummary',
      header: 'Action Due',
      width: pixel(145),
      renderCell: (row) => {
        if (!row.needsReconciliation && row.orderStatus === 'Feasible' && !row.accountId && row.remainingToCollect > 0) {
          return <Text weight="semibold" hasTabularNumbers>{`Collect ${formatUsd(row.remainingToCollect)}`}</Text>;
        }
        if (row.refundableAmount > 0) {
          return <Text weight="semibold" hasTabularNumbers>{`Refund ${formatUsd(row.refundableAmount)}`}</Text>;
        }
        if (row.needsReconciliation) {
          return <Text weight="semibold">Reconcile</Text>;
        }
        return (
          <Text type="supporting" hasTabularNumbers>
            {row.balance > 0 ? `Held ${formatUsd(row.balance)}` : 'Settled'}
          </Text>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: customer ? pixel(115) : pixel(165),
      align: 'end',
      renderCell: (row) => {
        const rowActions = getDepositActions(row, role);
        const primaryAct = rowActions.find(
          a => a.value === 'Collection' || a.value === 'Refund' || a.value === 'Reconciliation',
        );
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

        const secondaryCashActions = rowActions.filter(
          a => a.value !== primaryAct.value && a.value !== 'Cancel',
        );
        const moreItems: DropdownMenuOption[] = [
          ...secondaryCashActions.map(act => ({
            id: act.value,
            label: act.label,
            isDisabled: busy,
            onClick: () => openActionDialogForRecord(row, act.value),
          })),
          ...(secondaryCashActions.length > 0 ? [{ type: 'divider' as const }] : []),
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
              label={primaryAct.value === 'Collection' ? 'Collect' : primaryAct.value === 'Refund' ? 'Refund' : 'Reconcile'}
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
              <Heading level={2}>Security Deposits</Heading>
              <Text type="supporting">
                {role === 'Retail'
                  ? 'Submit Stage 1 security deposits from the Orders tab for Billing confirmation. Billing records legacy deposit receipts and refunds here.'
                  : 'Deposit receipts and refunds are separate from service invoices. Activation requires the full deposit or a waiver.'}
              </Text>
            </VStack>

            {hasQueueActions && (
              <SegmentedControl
                label="Deposit queue filter"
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

          {!isActionOpen && <ApiErrorBanner title="Deposit operation" error={error} onDismiss={() => setError(null)} />}
          {notice && <Text>{notice}</Text>}

          {!customer && (
            <HStack gap={2} vAlign="end" wrap="wrap">
              <TextInput
                type="search"
                label="Search deposits"
                isLabelHidden
                placeholder="Find by Order ID, customer name or phone..."
                startIcon={<Icon icon="search" />}
                hasClear
                width={320}
                value={query}
                onChange={setQuery}
              />
              <Button label="Search" variant="secondary" isLoading={loading} isDisabled={busy || loading} onClick={handleSearch} />
            </HStack>
          )}

          {loading && <Text>Loading deposit records…</Text>}
          {!loading && visibleRecords.length === 0 && (
            hasQueueActions && queueFilter === 'pending' && records.length > 0 ? (
              <Card variant="muted" padding={4}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <Text>All security deposits are up to date — no pending collection, refund, or reconciliation.</Text>
                  <Button size="sm" variant="secondary" label={`Show all (${records.length})`} onClick={() => setQueueFilter('all')} />
                </HStack>
              </Card>
            ) : (
              <Text>No matching deposit records.</Text>
            )
          )}

          {!loading && visibleRecords.length > 0 && (
            <VStack gap={3}>
              <ServerTruncationBanner shown={records.length} total={serverTotal} entityLabel="deposit records" />
              <Table<DepositRow>
                aria-label="Security Deposits"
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
                label="Security deposits pagination"
              />
            </VStack>
          )}

          {record && (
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
                        variant={act.value === 'Cancel' ? 'destructive' : idx === 0 ? 'primary' : 'secondary'}
                        label={act.label}
                        isDisabled={busy}
                        onClick={() => openActionDialogForRecord(record, act.value)}
                      />
                    ))}
                    <Button size="sm" variant="ghost" label="Close" onClick={() => setSelected('')} />
                  </HStack>
                </HStack>

                {record.needsReconciliation && <Text>Receipt allocation is unresolved. Collection, activation and refund are blocked until Billing records evidence-backed totals. A quote or unpaid invoice is not proof of deposit payment.</Text>}
                <MetadataList columns={3}>
                  <MetadataListItem label="Account">{record.accountId ?? 'Not activated'}</MetadataListItem>
                  <MetadataListItem label="Gross deposit">{formatUsd(record.grossAmount)}</MetadataListItem>
                  <MetadataListItem label={`Deposit discount (${record.discountPercent}%)`}>{formatUsd(record.grossAmount - record.requiredAmount)}</MetadataListItem>
                  <MetadataListItem label="Required deposit">{formatUsd(record.requiredAmount)}</MetadataListItem>
                  <MetadataListItem label="Verified collected">{formatUsd(record.collectedAmount)}</MetadataListItem>
                  <MetadataListItem label="Already refunded">{formatUsd(record.refundedAmount)}</MetadataListItem>
                  <MetadataListItem label="Held balance">{formatUsd(record.balance)}</MetadataListItem>
                  <MetadataListItem label="Remaining to collect">{formatUsd(record.remainingToCollect)}</MetadataListItem>
                  <MetadataListItem label="Refundable now">{formatUsd(record.refundableAmount)}</MetadataListItem>
                </MetadataList>
                {customer && <Text>To cancel or withdraw service, send a support query with your Order ID. Retail or Technical records the closure and Billing confirms the refund.</Text>}

                <Heading level={3}>Deposit history</Heading>
                {record.transactions.length === 0 && <Text>No verified transactions.</Text>}
                {record.transactions.map(t => (
                  <Card key={t.id} padding={3}>
                    <VStack gap={1}>
                      <Text weight="semibold">{t.kind} · {formatUsd(t.amount)} · {t.reference}</Text>
                      <Text>{t.method} · {t.actor ?? 'Historical evidence'}{t.retailShopId ? ` · Retail shop #${t.retailShopId}` : ''} · {new Date(t.at).toLocaleString()}</Text>
                      <Text>{t.note}</Text>
                      <Text type="supporting">Verified totals after record: collected {formatUsd(t.collectedAfter)}, refunded {formatUsd(t.refundedAfter)}{t.sourceInvoiceId ? ` · Legacy invoice ${t.sourceInvoiceId}` : ''}</Text>
                    </VStack>
                  </Card>
                ))}
              </VStack>
            </Card>
          )}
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
                <ApiErrorBanner title="Deposit operation" error={error} onDismiss={() => setError(null)} />
                <form id="deposit-action-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
                  <FormLayout>
                    {activeAction === 'Cancel' ? (
                      <TextInput
                        label="Cancellation reason"
                        value={note}
                        onChange={setNote}
                        isDisabled={busy}
                        isRequired
                      />
                    ) : activeAction === 'Reconciliation' ? (
                      <>
                        <Grid columns={2} gap={3}>
                          <TextInput
                            label="Total previously collected"
                            value={amount}
                            onChange={setAmount}
                            isDisabled={busy}
                            isRequired
                          />
                          <TextInput
                            label="Total previously refunded"
                            value={refunded}
                            onChange={setRefunded}
                            isDisabled={busy}
                            isRequired
                          />
                        </Grid>
                        <Text type="supporting">Reconciliation records historical totals only. It does not receive or send money again.</Text>
                        <TextInput
                          label="Evidence reference"
                          value={reference}
                          onChange={setReference}
                          placeholder={record ? `e.g. ${defaultDepositReference(record, 'Reconciliation')}` : undefined}
                          isDisabled={busy}
                        />
                        <TextInput
                          label="Evidence details (optional)"
                          value={note}
                          onChange={setNote}
                          placeholder="Optional — defaults automatically if left blank"
                          isDisabled={busy}
                        />
                      </>
                    ) : (
                      <>
                        <Grid columns={2} gap={3}>
                          <TextInput
                            label="Amount USD"
                            value={amount}
                            onChange={setAmount}
                            isDisabled={busy}
                            isRequired
                          />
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
                          placeholder={record && activeAction ? `e.g. ${defaultDepositReference(record, activeAction)} or bank txn ID` : undefined}
                          isDisabled={busy}
                        />
                        <TextInput
                          label="Note (optional)"
                          value={note}
                          onChange={setNote}
                          placeholder="Optional — defaults automatically if left blank"
                          isDisabled={busy}
                        />
                      </>
                    )}
                  </FormLayout>
                </form>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="ghost" label="Cancel" isDisabled={busy} onClick={() => setIsActionOpen(false)} />
                <Button
                  type="submit"
                  form="deposit-action-form"
                  variant={activeAction === 'Cancel' ? 'destructive' : 'primary'}
                  label={activeActionLabel}
                  isLoading={busy}
                  isDisabled={busy || loading}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
