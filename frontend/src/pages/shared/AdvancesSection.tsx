import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, formatUsd, ServerTruncationBanner } from '../../components/StatusViews';
import { apiRequest, getCollectionTotalCount } from '../../services/apiClient';
import { generateOperationId } from '../../services/paymentRetry';
import type { AdvanceView, UserRole } from '../../types/nexus';

type Action = 'Collection' | 'Allocation' | 'Refund';
const ADVANCE_COLLECTIBLE_STATUSES = new Set([
  'Feasible',
  'PendingFinalBilling',
  'ReadyForInstallation',
  'InstallationSubmitted',
  'Connected',
]);
const STATUS_LABELS: Record<string, string> = {
  NotConfigured: 'Advance policy not configured', NotRequired: 'No advance requested', Waived: 'Advance waived',
  Uncollected: 'Optional advance quoted', PartiallyCollected: 'Partially received', Available: 'Credit available',
  FullyAllocated: 'Advance fully used', RefundPending: 'Unused advance refundable', Refunded: 'Unused advance refunded',
  Closed: 'Closed with no unused advance',
};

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
  const [records, setRecords] = useState<AdvanceView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [selected, setSelected] = useState('');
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
  const customer = role === 'Customer';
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
  const record = records.find(r => r.orderId === selected);
  const actions = useMemo(() => {
    if (!record) return [];
    const result: Array<{ value: Action; label: string }> = [];
    const closed = record.orderStatus === 'Cancelled' || record.orderStatus === 'NotFeasible' || record.connectionStatus === 'PermanentlyInactive';
    if ((role === 'Retail' || role === 'Billing') && record.perConnectionAmount != null && !closed &&
        ADVANCE_COLLECTIBLE_STATUSES.has(record.orderStatus) && record.remainingToCollect > 0)
      result.push({ value: 'Collection', label: 'Record advance receipt' });
    if (role === 'Billing' && record.availableAmount > 0 && record.openInvoices.length > 0)
      result.push({ value: 'Allocation', label: 'Apply advance to invoice' });
    if (role === 'Billing' && record.refundableAmount > 0)
      result.push({ value: 'Refund', label: 'Record unused advance refund' });
    return result;
  }, [record, role]);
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

  const openActionDialog = (nextAction: Action) => {
    setAction(nextAction);
    setMethod('Cash');
    setError(null);
    setNotice(null);
    setNote('');
    if (!record) {
      setInvoiceId('');
      setAmount('');
      setReference('');
    } else {
      if (nextAction === 'Allocation') {
        const firstInvoice = record.openInvoices[0];
        setInvoiceId(firstInvoice ? String(firstInvoice.id) : '');
        setAmount(firstInvoice ? Math.min(record.availableAmount, firstInvoice.dueAmount).toFixed(2) : record.availableAmount.toFixed(2));
      } else if (nextAction === 'Collection') {
        setAmount(record.remainingToCollect.toFixed(2));
      } else {
        setAmount(record.refundableAmount.toFixed(2));
      }
      setReference(defaultAdvanceReference(record, nextAction));
    }
    setIsActionOpen(true);
  };

  const activeActionLabel = actions.find(a => a.value === activeAction)?.label ?? 'Record advance';

  return (
    <>
      <Card padding={5}>
        <VStack gap={4}>
          <VStack gap={0.5}>
            <Heading level={2}>Advance Payments</Heading>
            <Text type="supporting">Optional prepayments are separate from security deposits. Only actual receipts create credit applied explicitly to issued invoices.</Text>
          </VStack>

          {!isActionOpen && <ApiErrorBanner title="Advance operation" error={error} onDismiss={() => setError(null)} />}
          <ServerTruncationBanner shown={records.length} total={serverTotal} entityLabel="advance records" />
          {notice && <Text>{notice}</Text>}

          <HStack gap={3} vAlign="end" wrap="wrap">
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
                <Button label="Search" variant="secondary" isLoading={loading} isDisabled={busy || loading} onClick={() => void load(query)} />
              </HStack>
            )}
            <Selector
              label="Order advance"
              isDisabled={busy}
              value={record?.orderId ?? ''}
              options={records.map(r => {
                const statusText = STATUS_LABELS[r.status] ?? r.status;
                const hasActiveAdvance = (r.perConnectionAmount != null && r.perConnectionAmount > 0) || r.availableAmount > 0;
                return {
                  value: r.orderId,
                  label: `${r.orderId} · ${r.customerName}`,
                  description: hasActiveAdvance ? `${statusText} · ${formatUsd(r.availableAmount)} available` : statusText,
                };
              })}
              onChange={value => {
                setSelected(value);
                setInvoiceId('');
                setAmount('');
                setReference('');
                setNote('');
                setNotice(null);
                setIsActionOpen(false);
              }}
            />
          </HStack>

          {loading && <Text>Loading advance records…</Text>}
          {!loading && records.length === 0 && <Text>No matching advance records.</Text>}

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
                      <Text weight="semibold">{STATUS_LABELS[record.status] ?? record.status}</Text>
                      <Text type="supporting">Account: {record.accountId ?? 'Not activated'}</Text>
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
              <>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                  <Text weight="semibold">{STATUS_LABELS[record.status] ?? record.status}</Text>
                  {actions.length > 0 && (
                    <HStack gap={2} wrap="wrap">
                      {actions.map((act, idx) => (
                        <Button
                          key={act.value}
                          size="sm"
                          variant={idx === 0 ? 'primary' : 'secondary'}
                          label={act.label}
                          isDisabled={busy}
                          onClick={() => openActionDialog(act.value)}
                        />
                      ))}
                    </HStack>
                  )}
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
                  <Card key={t.id} variant="muted" padding={3}>
                    <VStack gap={1}>
                      <Text weight="semibold">{t.kind} · {formatUsd(t.amount)} · {t.reference}</Text>
                      <Text>{t.method} · {t.actor}{t.retailShopId ? ` · Retail shop #${t.retailShopId}` : ''} · {new Date(t.at).toLocaleString()}</Text>
                      <Text>{t.note}</Text>
                      <Text type="supporting">Unused credit after record: {formatUsd(t.availableAfter)}{t.invoiceId ? ` · Invoice #${t.invoiceId} · Payment #${t.paymentId}` : ''}</Text>
                    </VStack>
                  </Card>
                ))}
              </>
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
