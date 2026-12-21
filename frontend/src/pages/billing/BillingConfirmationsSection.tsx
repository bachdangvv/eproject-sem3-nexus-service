/**
 * Billing department confirmation queue for Stage 1 (initial security deposit) and Stage 2
 * (post-survey equipment/material/installation surcharges + 12.24% tax).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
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
  OrderStatusPill,
  ServiceTypeToken,
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import {
  confirmFinalPayment,
  confirmInitialPayment,
  getPendingBillingConfirmations,
  rejectFinalPayment,
  rejectInitialPayment,
  submitFinalPayment,
} from '../../services/orderWorkflowApi';
import type { OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';

export interface BillingConfirmationsSectionProps {
  refreshTrigger: number;
  onCountChange?: (count: number | null) => void;
  onChanged?: () => void;
}

type ConfirmationRow = OrderWorkflowView & Record<string, unknown> & { code: string };

function pendingReceipt(wf: OrderWorkflowView) {
  const stage = wf.order.status === 'PendingInitialBilling' ? 'InitialDeposit' : 'InstallationAdjustment';
  return wf.stagePayments.findLast((p) => p.stage === stage && p.status === 'PendingBilling');
}

function PaymentReview({ workflow }: { workflow: OrderWorkflowView }): JSX.Element {
  const { order, additionalChargeSubtotal, additionalChargeTax } = workflow;
  const initial = order.status === 'PendingInitialBilling';
  const receipt = pendingReceipt(workflow);
  const lines = order.request.connectionCount ?? 1;
  return (
    <VStack gap={4}>
      <Card variant="muted" padding={4}>
        <VStack gap={2}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <Text weight="medium">{initial ? 'Stage 1 Deposit' : 'Stage 2 Charges'}</Text>
            <Text weight="bold" hasTabularNumbers>{formatUsd(receipt?.amount ?? 0)}</Text>
          </HStack>
          {!initial && additionalChargeSubtotal > 0 && (
            <Text type="supporting" hasTabularNumbers>
              {formatUsd(additionalChargeSubtotal)} subtotal + {formatUsd(additionalChargeTax)} tax
            </Text>
          )}
          {!receipt && <Text type="supporting">No additional payment is required.</Text>}
        </VStack>
      </Card>
      <MetadataList columns={1}>
        <MetadataListItem label="Order">
          <CopyableId value={order.code} label="Order Code" />
        </MetadataListItem>
        <MetadataListItem label="Customer">{order.request.customerName}</MetadataListItem>
        <MetadataListItem label="Plan">
          {order.request.planName} · {lines} {lines === 1 ? 'line' : 'lines'}
        </MetadataListItem>
        {receipt && (
          <MetadataListItem label="Payment Method">
            {receipt.method === 'BankTransfer' ? 'Bank Transfer' : receipt.method}
          </MetadataListItem>
        )}
        {receipt && <MetadataListItem label="Reference">{receipt.reference}</MetadataListItem>}
        {receipt && <MetadataListItem label="Submitted By">{receipt.submittedBy}</MetadataListItem>}
        {receipt && (
          <MetadataListItem label="Submitted At">
            <Timestamp value={receipt.submittedAt} format="date_time" />
          </MetadataListItem>
        )}
        {receipt?.note && <MetadataListItem label="Note">{receipt.note}</MetadataListItem>}
      </MetadataList>
      <Text type="supporting">
        {initial
          ? 'Confirming sends this order to Technical for a field survey.'
          : 'Confirming sends this order to Technical for installation.'}
      </Text>
    </VStack>
  );
}

export function BillingConfirmationsSection({
  refreshTrigger,
  onCountChange,
  onChanged,
}: BillingConfirmationsSectionProps): JSX.Element {
  const toast = useToast();
  const [stageFilter, setStageFilter] = useState<'all' | 'initial' | 'final'>('all');
  const [items, setItems] = useState<OrderWorkflowView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [partialConfirmWarning, setPartialConfirmWarning] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<OrderWorkflowView | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const confirmingRef = useRef(false);

  const [rejectTarget, setRejectTarget] = useState<{ code: string; stage: 'initial' | 'final' } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [collectStage2Target, setCollectStage2Target] = useState<OrderWorkflowView | null>(null);
  const [payMethod, setPayMethod] = useState('Cash');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await getPendingBillingConfirmations(
        stageFilter === 'all' ? undefined : stageFilter,
      );
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setItems(data);
      onCountChange?.(data.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load Billing confirmations.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [onCountChange, stageFilter]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [load, refreshTrigger]);

  const rows: ConfirmationRow[] = useMemo(
    () => items.map((wf) => ({ ...wf, code: wf.order.code })),
    [items],
  );
  const pagination = useClientPagination(rows, {
    defaultPageSize: 10,
    resetKey: stageFilter,
  });

  const refreshQueue = async () => {
    if (onChanged) {
      onChanged();
    } else {
      await load();
    }
  };

  const closeConfirmation = () => {
    if (confirmingRef.current) return;
    setConfirmTarget(null);
    setConfirmNote('');
    setDialogError(null);
  };

  const handleConfirm = async () => {
    const wf = confirmTarget;
    if (!wf || busyCode || confirmingRef.current) return;
    const note = confirmNote.trim() || undefined;
    confirmingRef.current = true;
    setBusyCode(wf.order.code);
    setDialogError(null);
    setError(null);
    setPartialConfirmWarning(null);
    try {
      if (wf.order.status === 'PendingInitialBilling') {
        await confirmInitialPayment(wf.order.code, note);
        toast({ body: `Confirmed Stage 1 deposit for ${wf.order.code}. Dispatched to Technical survey.` });
      } else {
        await confirmFinalPayment(wf.order.code, note);
        toast({ body: `Confirmed Stage 2 payment for ${wf.order.code}. Dispatched to Technical installation.` });
      }
      setConfirmTarget(null);
      setConfirmNote('');
      setItems((prev) => prev.filter((item) => item.order.code !== wf.order.code));
      await refreshQueue();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      confirmingRef.current = false;
      setBusyCode(null);
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    setBusyCode(rejectTarget.code);
    setDialogError(null);
    try {
      if (rejectTarget.stage === 'initial') {
        await rejectInitialPayment(rejectTarget.code, rejectReason.trim());
      } else {
        await rejectFinalPayment(rejectTarget.code, rejectReason.trim());
      }
      toast({ body: `Rejected payment submission for ${rejectTarget.code}.` });
      setRejectTarget(null);
      setRejectReason('');
      setDialogError(null);
      await refreshQueue();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleCollectAndConfirmStage2 = async () => {
    if (!collectStage2Target || !payReference.trim()) return;
    const targetOrder = collectStage2Target;
    const trimmedRef = payReference.trim();
    setBusyCode(targetOrder.order.code);
    setDialogError(null);
    setError(null);
    setPartialConfirmWarning(null);
    try {
      await submitFinalPayment(targetOrder.order.code, {
        amount: targetOrder.additionalChargeRemaining,
        method: payMethod,
        reference: trimmedRef,
        note: payNote.trim() || 'Collected at Billing City Office',
      });
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Failed to record Stage 2 payment receipt.');
      setBusyCode(null);
      return;
    }

    try {
      await confirmFinalPayment(targetOrder.order.code, 'Collected and confirmed at Billing office.');
      toast({
        body: `Collected & confirmed ${formatUsd(targetOrder.additionalChargeRemaining)} for ${targetOrder.order.code}. Dispatched to Technical installation.`,
      });
      setCollectStage2Target(null);
      setPayReference('');
      setPayNote('');
      setDialogError(null);
      await refreshQueue();
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown confirmation error.';
      setCollectStage2Target(null);
      setPayReference('');
      setPayNote('');
      setDialogError(null);
      setPartialConfirmWarning(
        `Receipt ${trimmedRef} (${formatUsd(targetOrder.additionalChargeRemaining)}) was recorded for ${targetOrder.order.code}, but confirmation failed: ${reason} Use "Confirm" in the queue below to complete confirmation without collecting again.`,
      );
      await refreshQueue();
    } finally {
      setBusyCode(null);
    }
  };

  const columns: TableColumn<ConfirmationRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(220),
      renderCell: (wf) => {
        const isStage1 = wf.order.status === 'PendingInitialBilling';
        return (
          <VStack gap={1}>
            <CopyableId value={wf.order.code} label="Order Code" />
            <HStack gap={1.5} vAlign="center" wrap="wrap">
              <ServiceTypeToken type={wf.order.request.type} />
              <OrderStatusPill status={wf.order.status} />
              <Token
                size="sm"
                color={isStage1 ? 'blue' : 'purple'}
                label={isStage1 ? 'Stage 1 Deposit' : 'Stage 2 Charges'}
              />
            </HStack>
          </VStack>
        );
      },
    },
    {
      key: 'customer',
      header: 'Customer & Plan',
      width: proportional(1.2, { minWidth: 180 }),
      renderCell: (wf) => (
        <VStack gap={0.5}>
          <Text weight="medium">{wf.order.request.customerName}</Text>
          <Text type="supporting">
            {`${wf.order.request.planName} (${wf.order.request.connectionCount ?? 1} line)`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'payment',
      header: 'Payment Details',
      width: proportional(1.8, { minWidth: 250 }),
      renderCell: (wf) => {
        const isStage1 = wf.order.status === 'PendingInitialBilling';
        const pendingPayment = pendingReceipt(wf);

        if (isStage1) {
          return (
            <VStack gap={0.5}>
              <Text weight="medium" hasTabularNumbers>
                {pendingPayment
                  ? `${formatUsd(pendingPayment.amount)} (${pendingPayment.method})`
                  : `Required ${formatUsd(wf.depositRequired)}`}
              </Text>
              {pendingPayment && (
                <Text type="supporting">
                  {`Ref ${pendingPayment.reference} · by ${pendingPayment.submittedBy}`}
                </Text>
              )}
            </VStack>
          );
        }

        return (
          <VStack gap={0.5}>
            <Text weight="medium" hasTabularNumbers>
              {`Subtotal ${formatUsd(wf.additionalChargeSubtotal)} + 12.24% tax ${formatUsd(wf.additionalChargeTax)} = ${formatUsd(wf.additionalChargeTotal)}`}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              {pendingPayment
                ? `Receipt: ${formatUsd(pendingPayment.amount)} (${pendingPayment.method}, Ref ${pendingPayment.reference})`
                : wf.additionalChargeRemaining > 0
                  ? `Due: ${formatUsd(wf.additionalChargeRemaining)} · Awaiting receipt`
                  : '$0 No additional charge'}
            </Text>
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(160),
      align: 'end',
      renderCell: (wf) => {
        const isStage1 = wf.order.status === 'PendingInitialBilling';
        const pendingPayment = pendingReceipt(wf);
        const needsStage2Receipt = !isStage1 && wf.additionalChargeRemaining > 0 && !pendingPayment;
        const isBusy = busyCode === wf.order.code;

        const menuItems: DropdownMenuOption[] = [
          {
            id: 'workflow',
            label: 'View Workflow',
            onClick: () => setDrawerCode(wf.order.code),
          },
        ];
        if (pendingPayment) {
          menuItems.push({ type: 'divider' });
          menuItems.push({
            id: 'reject',
            label: 'Reject',
            variant: 'destructive',
            isDisabled: isBusy,
            onClick: () => {
              setRejectTarget({ code: wf.order.code, stage: isStage1 ? 'initial' : 'final' });
              setRejectReason('');
              setDialogError(null);
            },
          });
        }

        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            {needsStage2Receipt ? (
              <Button
                size="sm"
                variant="primary"
                label="Collect"
                isDisabled={isBusy}
                onClick={() => {
                  setCollectStage2Target(wf);
                  setPayMethod('Cash');
                  setPayReference('');
                  setPayNote('');
                  setDialogError(null);
                }}
              />
            ) : (
              <Button
                size="sm"
                variant="primary"
                label="Confirm"
                isLoading={isBusy}
                isDisabled={isBusy || (isStage1 && !pendingPayment)}
                onClick={() => {
                  setDialogError(null);
                  setConfirmNote('');
                  setConfirmTarget(wf);
                }}
              />
            )}
            {menuItems.length > 0 && (
              <MoreMenu
                size="sm"
                variant="ghost"
                alignment="end"
                label="More actions"
                items={menuItems}
              />
            )}
          </HStack>
        );
      },
    },
  ];

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <SegmentedControl
          label="Stage filter"
          value={stageFilter}
          onChange={(v) => setStageFilter(v as 'all' | 'initial' | 'final')}
        >
          <SegmentedControlItem value="all" label="All Pending" />
          <SegmentedControlItem value="initial" label="Stage 1 Deposit" />
          <SegmentedControlItem value="final" label="Stage 2 Charges" />
        </SegmentedControl>
      </HStack>

      <ApiErrorBanner title="Confirmation error" error={error} onDismiss={() => setError(null)} />
      {partialConfirmWarning && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          title="Stage 2 receipt recorded — confirmation still pending"
          description={partialConfirmWarning}
          isDismissable
          onDismiss={() => setPartialConfirmWarning(null)}
        />
      )}

      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="md" label="Loading..." />
          <Text type="supporting">Loading...</Text>
        </HStack>
      ) : items.length === 0 ? (
        <Card padding={6}>
          <EmptyState title="No pending confirmations" icon={<Icon icon="info" />} />
        </Card>
      ) : (
        <Card padding={4}>
          <VStack gap={3}>
            <Table<ConfirmationRow>
              aria-label="Pending Billing Confirmations"
              idKey="code"
              density="compact"
              dividers="rows"
              columns={columns}
              data={pagination.paginatedItems}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Billing confirmations pagination"
            />
          </VStack>
        </Card>
      )}

      {/* Confirm Stage 1 / Stage 2 Payment Dialog */}
      <Dialog
        isOpen={Boolean(confirmTarget)}
        onOpenChange={(open) => {
          if (!open) closeConfirmation();
        }}
        purpose="form"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={
                confirmTarget?.order.status === 'PendingInitialBilling'
                  ? `Confirm Stage 1 Deposit · ${confirmTarget.order.code}`
                  : `Confirm Stage 2 Payment · ${confirmTarget?.order.code ?? ''}`
              }
              onOpenChange={(open) => {
                if (!open) closeConfirmation();
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner
                  title="Confirmation failed"
                  error={dialogError}
                  onDismiss={() => setDialogError(null)}
                />
                {confirmTarget && <PaymentReview workflow={confirmTarget} />}
                <FormLayout>
                  <TextArea
                    label="Billing Confirmation Note (optional)"
                    value={confirmNote}
                    isDisabled={Boolean(busyCode)}
                    onChange={setConfirmNote}
                    placeholder="e.g. Receipt verified against bank statement"
                    maxLength={250}
                    rows={2}
                    isOptional
                  />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={Boolean(busyCode)}
                  onClick={closeConfirmation}
                />
                <Button
                  variant="primary"
                  label="Confirm & Dispatch"
                  isLoading={Boolean(busyCode)}
                  isDisabled={Boolean(busyCode)}
                  onClick={() => void handleConfirm()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Reject Dialog */}
      <Dialog
        isOpen={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open && !busyCode) {
            setRejectTarget(null);
            setDialogError(null);
          }
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={`Reject Payment · ${rejectTarget?.code ?? ''}`}
              onOpenChange={(open) => {
                if (!open && !busyCode) {
                  setRejectTarget(null);
                  setDialogError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner
                  title="Rejection failed"
                  error={dialogError}
                  onDismiss={() => setDialogError(null)}
                />
                <FormLayout>
                  <TextArea
                    label="Rejection Reason"
                    value={rejectReason}
                    onChange={setRejectReason}
                    placeholder="Explain why the receipt was rejected..."
                    isDisabled={Boolean(busyCode)}
                    isRequired
                  />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={Boolean(busyCode)}
                  onClick={() => {
                    setRejectTarget(null);
                    setDialogError(null);
                  }}
                />
                <Button
                  variant="primary"
                  label="Reject Submission"
                  isLoading={Boolean(busyCode)}
                  isDisabled={!rejectReason.trim() || Boolean(busyCode)}
                  onClick={() => void handleRejectSubmit()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Collect & Confirm Stage 2 Dialog */}
      <Dialog
        isOpen={Boolean(collectStage2Target)}
        onOpenChange={(open) => {
          if (!open && !busyCode) {
            setCollectStage2Target(null);
            setDialogError(null);
          }
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title={`Collect Stage 2 Charges · ${collectStage2Target?.order.code ?? ''}`}
              subtitle={
                collectStage2Target
                  ? `Amount due: ${formatUsd(collectStage2Target.additionalChargeRemaining)} (incl. 12.24% service tax)`
                  : undefined
              }
              onOpenChange={(open) => {
                if (!open && !busyCode) {
                  setCollectStage2Target(null);
                  setDialogError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner
                  title="Collection failed"
                  error={dialogError}
                  onDismiss={() => setDialogError(null)}
                />
                <FormLayout>
                  <Selector
                    label="Payment Method"
                    value={payMethod}
                    isDisabled={Boolean(busyCode)}
                    onChange={setPayMethod}
                    options={[
                      { value: 'Cash', label: 'Cash' },
                      { value: 'BankTransfer', label: 'Bank Transfer' },
                      { value: 'Cheque', label: 'Cheque' },
                    ]}
                  />
                  <TextInput
                    label="Receipt Reference"
                    value={payReference}
                    isDisabled={Boolean(busyCode)}
                    onChange={setPayReference}
                    placeholder="e.g. RCP-STAGE2-001"
                    isRequired
                  />
                  <TextArea
                    label="Note (optional)"
                    value={payNote}
                    isDisabled={Boolean(busyCode)}
                    onChange={setPayNote}
                  />
                </FormLayout>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={Boolean(busyCode)}
                  onClick={() => {
                    setCollectStage2Target(null);
                    setDialogError(null);
                  }}
                />
                <Button
                  variant="primary"
                  label="Collect & Confirm"
                  isLoading={Boolean(busyCode)}
                  isDisabled={!payReference.trim() || Boolean(busyCode)}
                  onClick={() => void handleCollectAndConfirmStage2()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <OrderWorkflowDrawer orderCode={drawerCode} onClose={() => setDrawerCode(null)} />
    </VStack>
  );
}
