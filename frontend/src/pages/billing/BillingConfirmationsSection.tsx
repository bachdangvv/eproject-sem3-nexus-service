/**
 * Billing department confirmation queue for Stage 1 (initial security deposit) and Stage 2
 * (post-survey equipment/material/installation surcharges + 12.24% tax).
 */
import { useCallback, useEffect, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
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
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<{ code: string; stage: 'initial' | 'final' } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [collectStage2Target, setCollectStage2Target] = useState<OrderWorkflowView | null>(null);
  const [payMethod, setPayMethod] = useState('Cash');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getPendingBillingConfirmations(
        stageFilter === 'all' ? undefined : stageFilter,
      );
      setItems(data);
      onCountChange?.(data.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Billing confirmations.');
    } finally {
      setLoading(false);
    }
  }, [onCountChange, stageFilter]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const handleConfirm = async (wf: OrderWorkflowView) => {
    setBusyCode(wf.order.code);
    setError(null);
    try {
      if (wf.order.status === 'PendingInitialBilling') {
        await confirmInitialPayment(wf.order.code);
        toast({ body: `Confirmed Stage 1 deposit for ${wf.order.code}. Dispatched to Technical survey.` });
      } else {
        await confirmFinalPayment(wf.order.code);
        toast({ body: `Confirmed Stage 2 payment for ${wf.order.code}. Dispatched to Technical installation.` });
      }
      onChanged?.();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    setBusyCode(rejectTarget.code);
    setError(null);
    try {
      if (rejectTarget.stage === 'initial') {
        await rejectInitialPayment(rejectTarget.code, rejectReason);
      } else {
        await rejectFinalPayment(rejectTarget.code, rejectReason);
      }
      toast({ body: `Rejected payment submission for ${rejectTarget.code}.` });
      setRejectTarget(null);
      setRejectReason('');
      onChanged?.();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusyCode(null);
    }
  };

  const handleCollectAndConfirmStage2 = async () => {
    if (!collectStage2Target || !payReference.trim()) return;
    setBusyCode(collectStage2Target.order.code);
    setError(null);
    try {
      await submitFinalPayment(collectStage2Target.order.code, {
        amount: collectStage2Target.additionalChargeRemaining,
        method: payMethod,
        reference: payReference,
        note: payNote || 'Collected at Billing City Office',
      });
      await confirmFinalPayment(collectStage2Target.order.code, 'Collected and confirmed at Billing office.');
      toast({
        body: `Collected & confirmed ${formatUsd(collectStage2Target.additionalChargeRemaining)} for ${collectStage2Target.order.code}. Dispatched to Technical installation.`,
      });
      setCollectStage2Target(null);
      setPayReference('');
      setPayNote('');
      onChanged?.();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect & confirm Stage 2 payment.');
    } finally {
      setBusyCode(null);
    }
  };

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
        <VStack gap={3}>
          {items.map((wf) => {
            const isStage1 = wf.order.status === 'PendingInitialBilling';
            const pendingPayment = wf.stagePayments
              .filter(
                (p) =>
                  p.stage === (isStage1 ? 'InitialDeposit' : 'InstallationAdjustment') &&
                  p.status === 'PendingBilling',
              )
              .slice(-1)[0];
            const needsStage2Receipt = !isStage1 && wf.additionalChargeRemaining > 0 && !pendingPayment;

            return (
              <Card key={wf.order.code} padding={4}>
                <VStack gap={3}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <CopyableId value={wf.order.code} label="Order Code" />
                      <ServiceTypeToken type={wf.order.request.type} />
                      <OrderStatusPill status={wf.order.status} />
                      <Token
                        size="sm"
                        color={isStage1 ? 'blue' : 'purple'}
                        label={isStage1 ? 'Stage 1 Deposit' : 'Stage 2 Charges'}
                      />
                    </HStack>
                    <HStack gap={2} wrap="wrap">
                      <Button
                        size="sm"
                        variant="secondary"
                        label="Workflow"
                        onClick={() => setDrawerCode(wf.order.code)}
                      />
                      {pendingPayment && (
                        <Button
                          size="sm"
                          variant="secondary"
                          label="Reject"
                          isDisabled={busyCode === wf.order.code}
                          onClick={() => {
                            setRejectTarget({ code: wf.order.code, stage: isStage1 ? 'initial' : 'final' });
                            setRejectReason('');
                          }}
                        />
                      )}
                      {needsStage2Receipt ? (
                        <Button
                          size="sm"
                          variant="primary"
                          label={`Collect & Confirm (${formatUsd(wf.additionalChargeRemaining)})`}
                          isDisabled={busyCode === wf.order.code}
                          onClick={() => {
                            setCollectStage2Target(wf);
                            setPayMethod('Cash');
                            setPayReference('');
                            setPayNote('');
                          }}
                        />
                      ) : (
                        <Button
                          size="sm"
                          variant="primary"
                          label={
                            isStage1
                              ? 'Confirm Deposit'
                              : wf.additionalChargeRemaining === 0 && !pendingPayment
                                ? 'Confirm $0'
                                : 'Confirm Stage 2'
                          }
                          isLoading={busyCode === wf.order.code}
                          onClick={() => void handleConfirm(wf)}
                        />
                      )}
                    </HStack>
                  </HStack>

                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer">{wf.order.request.customerName}</MetadataListItem>
                    <MetadataListItem label="Plan & Lines">
                      {`${wf.order.request.planName} (${wf.order.request.connectionCount ?? 1} line)`}
                    </MetadataListItem>
                    {isStage1 ? (
                      <MetadataListItem label="Submitted Stage 1 Deposit">
                        {pendingPayment
                          ? `${formatUsd(pendingPayment.amount)} (${pendingPayment.method} · Ref ${pendingPayment.reference} · by ${pendingPayment.submittedBy})`
                          : `Required ${formatUsd(wf.depositRequired)}`}
                      </MetadataListItem>
                    ) : (
                      <MetadataListItem label="Approved Stage 2 Post-Survey Charges">
                        {`Subtotal ${formatUsd(wf.additionalChargeSubtotal)} + 12.24% tax ${formatUsd(wf.additionalChargeTax)} = ${formatUsd(wf.additionalChargeTotal)}${pendingPayment ? ` · Receipt: ${formatUsd(pendingPayment.amount)} (${pendingPayment.method}, Ref ${pendingPayment.reference})` : wf.additionalChargeRemaining > 0 ? ' · Awaiting receipt submission' : ' · $0 No additional charge'}`}
                      </MetadataListItem>
                    )}
                  </MetadataList>
                </VStack>
              </Card>
            );
          })}
        </VStack>
      )}

      {/* Reject Dialog */}
      <Dialog
        isOpen={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
        width={480}
      >
        <Layout
          header={<DialogHeader title={`Reject Payment · ${rejectTarget?.code ?? ''}`} />}
          content={
            <LayoutContent>
              <FormLayout>
                <TextArea
                  label="Rejection Reason"
                  value={rejectReason}
                  onChange={setRejectReason}
                  placeholder="Explain why the receipt was rejected..."
                  isRequired
                />
              </FormLayout>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Cancel" onClick={() => setRejectTarget(null)} />
                <Button
                  variant="primary"
                  label="Reject Submission"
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
          if (!open) setCollectStage2Target(null);
        }}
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
            />
          }
          content={
            <LayoutContent>
              <FormLayout>
                <Selector
                  label="Payment Method"
                  value={payMethod}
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
                  onChange={setPayReference}
                  placeholder="e.g. RCP-STAGE2-001"
                  isRequired
                />
                <TextArea label="Note (optional)" value={payNote} onChange={setPayNote} />
              </FormLayout>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Cancel" onClick={() => setCollectStage2Target(null)} />
                <Button
                  variant="primary"
                  label="Collect & Confirm"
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
