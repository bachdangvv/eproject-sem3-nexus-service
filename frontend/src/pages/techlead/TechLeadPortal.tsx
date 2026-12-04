/**
 * Tech Lead workspace portal covering Step 5 (Survey Report review & post-survey repricing with 12.24% tax),
 * Step 8 (Installation Report acceptance & Connection activation), Overdue lifecycle controls, orders, and plan changes.
 */
import { useCallback, useEffect, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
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
import { SERVICE_TAX_RATE } from '../../data/tariffs';
import { RoutePath, useRouter } from '../../router/router';
import {
  getTechLeadWorkflowQueue,
  reviewInstallationReport,
  reviewSurveyReport,
} from '../../services/orderWorkflowApi';
import type { OrderWorkflowView, SurveyReportView } from '../../types/nexus';
import { printInstallationReport, printSurveyReport } from '../../utils/printWorkflowReport';
import { OrderWorkflowDrawer, WorkflowAttachmentPreview } from '../shared/OrderWorkflowDrawer';
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { TechnicalLifecycleSection } from '../technical/TechnicalLifecycleSection';
import { TechnicalOrdersSection } from '../technical/TechnicalOrdersSection';

export type TechLeadSection = 'surveys' | 'activations' | 'lifecycle' | 'orders' | 'plan-changes';

const SECTION_META: Record<
  TechLeadSection,
  { title: string; tokenLabel: string; singularLabel: string; pluralLabel: string }
> = {
  surveys: {
    title: 'Survey Reviews',
    tokenLabel: 'Surveys',
    singularLabel: 'pending survey',
    pluralLabel: 'pending surveys',
  },
  activations: {
    title: 'Installation Activations',
    tokenLabel: 'Activations',
    singularLabel: 'pending activation',
    pluralLabel: 'pending activations',
  },
  lifecycle: {
    title: 'Connections',
    tokenLabel: 'Lifecycle',
    singularLabel: 'connection',
    pluralLabel: 'connections',
  },
  orders: {
    title: 'All Orders',
    tokenLabel: 'Orders',
    singularLabel: 'order',
    pluralLabel: 'orders',
  },
  'plan-changes': {
    title: 'Plan Changes',
    tokenLabel: 'Plan Changes',
    singularLabel: 'request',
    pluralLabel: 'requests',
  },
};

export function TechLeadPortal({ section = 'surveys' }: { section?: TechLeadSection }): JSX.Element {
  const { navigate } = useRouter();
  const toast = useToast();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [queue, setQueue] = useState<OrderWorkflowView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sectionCount, setSectionCount] = useState<number | null>(null);
  const [drawerOrderCode, setDrawerOrderCode] = useState<string | null>(null);

  const [reviewingSurveyOrder, setReviewingSurveyOrder] = useState<OrderWorkflowView | null>(null);
  const [surveyDecision, setSurveyDecision] = useState<'Approved' | 'RejectedForResurvey' | 'NotFeasible'>('Approved');
  const [approvedEquipFee, setApprovedEquipFee] = useState('0');
  const [approvedInstallFee, setApprovedInstallFee] = useState('0');
  const [materialEdits, setMaterialEdits] = useState<Record<number, { qty: string; price: string }>>({});
  const [surveyReviewNote, setSurveyReviewNote] = useState('');
  const [submittingSurvey, setSubmittingSurvey] = useState(false);
  const [surveyReviewError, setSurveyReviewError] = useState<string | null>(null);

  const [reviewingInstallOrder, setReviewingInstallOrder] = useState<OrderWorkflowView | null>(null);
  const [installDecision, setInstallDecision] = useState<'Approved' | 'RejectedForRework'>('Approved');
  const [installReviewNote, setInstallReviewNote] = useState('');
  const [submittingInstall, setSubmittingInstall] = useState(false);
  const [installReviewError, setInstallReviewError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    if (section !== 'surveys' && section !== 'activations') return;
    setLoading(true);
    setError(null);
    try {
      const data = await getTechLeadWorkflowQueue(section);
      setQueue(data);
      setSectionCount(data.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Tech Lead queue.');
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, refreshTrigger]);

  const openSurveyModal = (wf: OrderWorkflowView) => {
    const latest = wf.surveyReports[wf.surveyReports.length - 1];
    if (!latest) return;
    setReviewingSurveyOrder(wf);
    setSurveyDecision('Approved');
    setApprovedEquipFee(String(latest.proposedEquipmentFee ?? 0));
    setApprovedInstallFee(String(latest.proposedInstallationFee ?? 0));
    const edits: Record<number, { qty: string; price: string }> = {};
    for (const m of latest.materials) {
      edits[m.id] = { qty: String(m.approvedQuantity), price: String(m.approvedUnitPrice) };
    }
    setMaterialEdits(edits);
    setSurveyReviewNote('');
    setSurveyReviewError(null);
  };

  const openInstallModal = (wf: OrderWorkflowView) => {
    setReviewingInstallOrder(wf);
    setInstallDecision('Approved');
    setInstallReviewNote('');
    setInstallReviewError(null);
  };

  const latestReviewSurvey: SurveyReportView | null = reviewingSurveyOrder
    ? reviewingSurveyOrder.surveyReports[reviewingSurveyOrder.surveyReports.length - 1] ?? null
    : null;

  const computedReprice = (() => {
    const equip = Math.max(0, Number(approvedEquipFee) || 0);
    const install = Math.max(0, Number(approvedInstallFee) || 0);
    let matTotal = 0;
    if (latestReviewSurvey) {
      for (const m of latestReviewSurvey.materials) {
        const edit = materialEdits[m.id];
        const q = Math.max(0, Number(edit?.qty ?? m.approvedQuantity) || 0);
        const p = Math.max(0, Number(edit?.price ?? m.approvedUnitPrice) || 0);
        matTotal += Math.round(q * p * 100) / 100;
      }
    }
    const subtotal = Math.round((equip + install + matTotal) * 100) / 100;
    const tax = Math.round(subtotal * SERVICE_TAX_RATE * 100) / 100;
    return { equip, install, matTotal, subtotal, tax, total: Math.round((subtotal + tax) * 100) / 100 };
  })();

  const handleSubmitSurveyReview = async () => {
    if (!reviewingSurveyOrder || !latestReviewSurvey) return;
    setSubmittingSurvey(true);
    setSurveyReviewError(null);
    try {
      const materialsPayload = latestReviewSurvey.materials.map((m) => {
        const edit = materialEdits[m.id];
        return {
          id: m.id,
          approvedQuantity: Math.max(0, Number(edit?.qty ?? m.approvedQuantity) || 0),
          approvedUnitPrice: Math.max(0, Number(edit?.price ?? m.approvedUnitPrice) || 0),
        };
      });
      await reviewSurveyReport(reviewingSurveyOrder.order.code, {
        decision: surveyDecision,
        approvedEquipmentFee: Math.max(0, Number(approvedEquipFee) || 0),
        approvedInstallationFee: Math.max(0, Number(approvedInstallFee) || 0),
        reviewNote: surveyReviewNote.trim() || null,
        materials: surveyDecision === 'Approved' ? materialsPayload : undefined,
      });
      toast({
        body:
          surveyDecision === 'Approved'
            ? `Approved ${reviewingSurveyOrder.order.code} (Stage 2 total: ${formatUsd(computedReprice.total)} incl. 12.24% tax). Sent to Billing.`
            : `Updated ${reviewingSurveyOrder.order.code} -> ${surveyDecision}.`,
      });
      setReviewingSurveyOrder(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      setSurveyReviewError(err instanceof Error ? err.message : 'Unable to submit survey review.');
    } finally {
      setSubmittingSurvey(false);
    }
  };

  const handleSubmitInstallReview = async () => {
    if (!reviewingInstallOrder) return;
    setSubmittingInstall(true);
    setInstallReviewError(null);
    try {
      const updated = await reviewInstallationReport(reviewingInstallOrder.order.code, {
        decision: installDecision,
        reviewNote: installReviewNote.trim() || null,
      });
      toast({
        body:
          installDecision === 'Approved'
            ? `Activated ${updated.order.code} · Account ID ${updated.order.accountId ?? ''}`
            : `Returned ${updated.order.code} to Technical for installation rework.`,
      });
      setReviewingInstallOrder(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      setInstallReviewError(err instanceof Error ? err.message : 'Unable to submit installation review.');
    } finally {
      setSubmittingInstall(false);
    }
  };

  const meta = SECTION_META[section];

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Token size="sm" color="purple" label="Tech Lead" />
            <Heading level={1}>{meta.title}</Heading>
          </HStack>
          <HStack gap={2} vAlign="center">
            <Badge
              variant="neutral"
              label={
                sectionCount !== null
                  ? `${sectionCount} ${sectionCount === 1 ? meta.singularLabel : meta.pluralLabel}`
                  : '...'
              }
            />
            <Button
              size="sm"
              variant="secondary"
              label="Refresh"
              isLoading={loading}
              onClick={() => setRefreshTrigger((prev) => prev + 1)}
            />
          </HStack>
        </HStack>
      </Card>

      {(section === 'surveys' || section === 'activations') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Tech Lead approval queue"
            value={section}
            onChange={(val) =>
              navigate(val === 'activations' ? RoutePath.TECH_LEAD_ACTIVATIONS : RoutePath.TECH_LEAD_SURVEYS)
            }
          >
            <SegmentedControlItem value="surveys" label="Survey Reviews" />
            <SegmentedControlItem value="activations" label="Activations" />
          </SegmentedControl>
        </HStack>
      )}

      <ApiErrorBanner title="Queue error" error={error} onDismiss={() => setError(null)} />

      {(section === 'surveys' || section === 'activations') && (
        <>
          {loading ? (
            <HStack gap={2} vAlign="center">
              <Spinner size="md" label="Loading..." />
              <Text type="supporting">Loading...</Text>
            </HStack>
          ) : queue.length === 0 ? (
            <Card padding={6}>
              <EmptyState
                title={section === 'surveys' ? 'No pending surveys' : 'No pending activations'}
                icon={<Icon icon="info" />}
              />
            </Card>
          ) : (
            <VStack gap={4}>
              {queue.map((wf) => {
                const latestSurvey = wf.surveyReports[wf.surveyReports.length - 1];
                const latestInstall = wf.installationReports[wf.installationReports.length - 1];
                return (
                  <Card key={wf.order.code} padding={4}>
                    <VStack gap={3}>
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <CopyableId value={wf.order.code} label="Order Code" />
                          <ServiceTypeToken type={wf.order.request.type} />
                          <OrderStatusPill status={wf.order.status} />
                        </HStack>
                        <HStack gap={2} wrap="wrap">
                          <Button
                            size="sm"
                            variant="secondary"
                            label="Workflow"
                            onClick={() => setDrawerOrderCode(wf.order.code)}
                          />
                          {section === 'surveys' && latestSurvey && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                label="Print Survey"
                                onClick={() => printSurveyReport(wf, latestSurvey)}
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                label="Review & Reprice"
                                onClick={() => openSurveyModal(wf)}
                              />
                            </>
                          )}
                          {section === 'activations' && latestInstall && (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                label="Print Installation"
                                onClick={() => printInstallationReport(wf, latestInstall)}
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                label="Review & Activate"
                                onClick={() => openInstallModal(wf)}
                              />
                            </>
                          )}
                        </HStack>
                      </HStack>

                      <MetadataList columns={2}>
                        <MetadataListItem label="Customer">
                          {`${wf.order.request.customerName} (${wf.order.request.address})`}
                        </MetadataListItem>
                        <MetadataListItem label="Plan & Deposit">
                          {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1} · Deposit ${formatUsd(wf.depositCollected)}/${formatUsd(wf.depositRequired)}`}
                        </MetadataListItem>
                        {section === 'surveys' && latestSurvey && (
                          <>
                            <MetadataListItem label={`Survey v${latestSurvey.version} Findings`}>
                              {`By ${latestSurvey.surveyedBy} · Distance ${latestSurvey.distanceOk ? 'OK' : 'FAIL'}${latestSurvey.distanceMeters != null ? ` (${latestSurvey.distanceMeters}m)` : ''} · Server ${latestSurvey.serverAvailable ? 'OK' : 'FAIL'}${latestSurvey.landlineFeasible !== null ? ` · Landline ${latestSurvey.landlineFeasible ? 'OK' : 'FAIL'}` : ''}`}
                            </MetadataListItem>
                            <MetadataListItem label="Proposed Surcharges">
                              {`Equipment ${formatUsd(latestSurvey.proposedEquipmentFee)} · Install ${formatUsd(latestSurvey.proposedInstallationFee)} · ${latestSurvey.materials.length} material item(s)`}
                            </MetadataListItem>
                          </>
                        )}
                        {section === 'activations' && latestInstall && (
                          <>
                            <MetadataListItem label={`Installation v${latestInstall.version}`}>
                              {`By ${latestInstall.installedBy} · Equipment: ${latestInstall.assignedProductName || 'None'} × ${latestInstall.equipmentQuantity}${latestInstall.serialNumber ? ` (S/N ${latestInstall.serialNumber})` : ''}`}
                            </MetadataListItem>
                            <MetadataListItem label="Handover & Test">
                              {`Signal ${latestInstall.signalTestPassed ? 'PASSED' : 'FAILED'}${latestInstall.measuredSpeedKbps ? ` (${latestInstall.measuredSpeedKbps} Kbps)` : ''} · Customer rep: ${latestInstall.customerRepresentative}`}
                            </MetadataListItem>
                          </>
                        )}
                      </MetadataList>
                    </VStack>
                  </Card>
                );
              })}
            </VStack>
          )}
        </>
      )}

      {section === 'lifecycle' && (
        <TechnicalLifecycleSection
          refreshTrigger={refreshTrigger}
          onCountChange={setSectionCount}
          onRefreshingChange={setLoading}
        />
      )}
      {section === 'orders' && (
        <TechnicalOrdersSection
          refreshTrigger={refreshTrigger}
          onCountChange={setSectionCount}
          onRefreshingChange={setLoading}
        />
      )}
      {section === 'plan-changes' && (
        <PlanChangesSection
          roleMode="technical"
          refreshTrigger={refreshTrigger}
          onCountChange={setSectionCount}
          onRefreshingChange={setLoading}
        />
      )}

      {/* Step 5 Survey Review & Repricing Dialog */}
      <Dialog
        isOpen={Boolean(reviewingSurveyOrder)}
        onOpenChange={(open) => {
          if (!open && !submittingSurvey) setReviewingSurveyOrder(null);
        }}
        width={720}
      >
        <Layout
          header={
            <DialogHeader
              title={`Review Survey · ${reviewingSurveyOrder?.order.code ?? ''}`}
              onOpenChange={(open) => {
                if (!open && !submittingSurvey) setReviewingSurveyOrder(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {reviewingSurveyOrder && latestReviewSurvey && (
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Review failed"
                    error={surveyReviewError}
                    onDismiss={() => setSurveyReviewError(null)}
                  />
                  <Section variant="muted" padding={3}>
                    <VStack gap={1}>
                      <Text weight="semibold">
                        Survey v{latestReviewSurvey.version} by {latestReviewSurvey.surveyedBy} ·{' '}
                        <Timestamp value={latestReviewSurvey.surveyedAt} format="date_time" />
                      </Text>
                      <Text type="supporting">
                        Distance: {latestReviewSurvey.distanceOk ? 'PASS' : 'FAIL'}
                        {latestReviewSurvey.distanceMeters != null ? ` (${latestReviewSurvey.distanceMeters}m)` : ''} ·
                        Server: {latestReviewSurvey.serverAvailable ? 'PASS' : 'FAIL'}
                        {latestReviewSurvey.landlineFeasible !== null
                          ? ` · Landline: ${latestReviewSurvey.landlineFeasible ? 'PASS' : 'FAIL'}`
                          : ''}
                      </Text>
                      {latestReviewSurvey.siteNotes && (
                        <Text type="supporting">Notes: {latestReviewSurvey.siteNotes}</Text>
                      )}
                      {latestReviewSurvey.attachmentDocumentId && (
                        <WorkflowAttachmentPreview
                          documentId={latestReviewSurvey.attachmentDocumentId}
                          fileName={latestReviewSurvey.attachmentFileName}
                        />
                      )}
                    </VStack>
                  </Section>

                  <FormLayout>
                    <Selector
                      label="Decision"
                      value={surveyDecision}
                      onChange={(val) =>
                        setSurveyDecision(val as 'Approved' | 'RejectedForResurvey' | 'NotFeasible')
                      }
                      options={[
                        { value: 'Approved', label: 'Approve & Send to Billing' },
                        { value: 'RejectedForResurvey', label: 'Return for Re-Survey' },
                        { value: 'NotFeasible', label: 'Not Feasible' },
                      ]}
                    />

                    {surveyDecision === 'Approved' && (
                      <VStack gap={3}>
                        <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
                          <TextInput
                            label="Approved Equipment Surcharge (USD)"
                            inputMode="decimal"
                            value={approvedEquipFee}
                            onChange={setApprovedEquipFee}
                          />
                          <TextInput
                            label="Approved Installation Fee (USD)"
                            inputMode="decimal"
                            value={approvedInstallFee}
                            onChange={setApprovedInstallFee}
                          />
                        </Grid>

                        {latestReviewSurvey.materials.length > 0 && (
                          <VStack gap={2}>
                            <Text type="eyebrow">ADJUST SURVEY MATERIALS</Text>
                            {latestReviewSurvey.materials.map((m) => {
                              const edit = materialEdits[m.id] ?? {
                                qty: String(m.approvedQuantity),
                                price: String(m.approvedUnitPrice),
                              };
                              return (
                                <Grid key={m.id} columns={{ minWidth: 140, max: 3 }} gap={2} align="end">
                                  <Text weight="medium">
                                    {m.itemName} ({m.unit})
                                  </Text>
                                  <TextInput
                                    label="Approved Qty"
                                    inputMode="decimal"
                                    value={edit.qty}
                                    onChange={(v) =>
                                      setMaterialEdits((prev) => ({
                                        ...prev,
                                        [m.id]: { ...edit, qty: v },
                                      }))
                                    }
                                  />
                                  <TextInput
                                    label="Approved Unit Price ($)"
                                    inputMode="decimal"
                                    value={edit.price}
                                    onChange={(v) =>
                                      setMaterialEdits((prev) => ({
                                        ...prev,
                                        [m.id]: { ...edit, price: v },
                                      }))
                                    }
                                  />
                                </Grid>
                              );
                            })}
                          </VStack>
                        )}

                        <Divider />
                        <Section variant="muted" padding={3}>
                          <MetadataList columns={1}>
                            <MetadataListItem label="Equipment + Materials + Install">
                              {`${formatUsd(computedReprice.equip)} + ${formatUsd(computedReprice.matTotal)} + ${formatUsd(computedReprice.install)} = ${formatUsd(computedReprice.subtotal)}`}
                            </MetadataListItem>
                            <MetadataListItem label="Government Service Tax (12.24%)">
                              {formatUsd(computedReprice.tax)}
                            </MetadataListItem>
                            <MetadataListItem label="Final Stage 2 Amount Due">
                              <Text weight="bold">{formatUsd(computedReprice.total)}</Text>
                            </MetadataListItem>
                          </MetadataList>
                        </Section>
                      </VStack>
                    )}

                    <TextArea
                      label={surveyDecision === 'Approved' ? 'Review Note (optional)' : 'Reason / Instructions (required)'}
                      value={surveyReviewNote}
                      onChange={setSurveyReviewNote}
                      isRequired={surveyDecision !== 'Approved'}
                    />
                  </FormLayout>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={submittingSurvey}
                  onClick={() => setReviewingSurveyOrder(null)}
                />
                <Button
                  variant="primary"
                  label={surveyDecision === 'Approved' ? 'Approve & Send to Billing' : 'Submit Decision'}
                  isLoading={submittingSurvey}
                  onClick={() => void handleSubmitSurveyReview()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Step 8 Installation Acceptance & Activation Dialog */}
      <Dialog
        isOpen={Boolean(reviewingInstallOrder)}
        onOpenChange={(open) => {
          if (!open && !submittingInstall) setReviewingInstallOrder(null);
        }}
        width={600}
      >
        <Layout
          header={
            <DialogHeader
              title={`Activate Connection · ${reviewingInstallOrder?.order.code ?? ''}`}
              onOpenChange={(open) => {
                if (!open && !submittingInstall) setReviewingInstallOrder(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {reviewingInstallOrder && (
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Activation failed"
                    error={installReviewError}
                    onDismiss={() => setInstallReviewError(null)}
                  />
                  {(() => {
                    const latest =
                      reviewingInstallOrder.installationReports[
                        reviewingInstallOrder.installationReports.length - 1
                      ];
                    if (!latest) return null;
                    return (
                      <Section variant="muted" padding={3}>
                        <VStack gap={1}>
                          <Text weight="semibold">
                            Installation Report v{latest.version} by {latest.installedBy}
                          </Text>
                          <Text type="supporting">
                            Equipment: {latest.assignedProductName || 'None'} × {latest.equipmentQuantity}
                            {latest.serialNumber ? ` · S/N ${latest.serialNumber}` : ''}
                          </Text>
                          <Text type="supporting">
                            Signal Test: {latest.signalTestPassed ? 'PASSED' : 'FAILED'}
                            {latest.measuredSpeedKbps ? ` (${latest.measuredSpeedKbps} Kbps)` : ''} · Customer Rep:{' '}
                            {latest.customerRepresentative}
                          </Text>
                          {latest.materials.length > 0 && (
                            <Text type="supporting">
                              Materials delivered: {latest.materials.map((m) => `${m.itemName} (${m.quantity} ${m.unit})`).join(', ')}
                            </Text>
                          )}
                          {latest.attachmentDocumentId && (
                            <WorkflowAttachmentPreview
                              documentId={latest.attachmentDocumentId}
                              fileName={latest.attachmentFileName}
                            />
                          )}
                        </VStack>
                      </Section>
                    );
                  })()}

                  <FormLayout>
                    <Selector
                      label="Decision"
                      value={installDecision}
                      onChange={(val) =>
                        setInstallDecision(val as 'Approved' | 'RejectedForRework')
                      }
                      options={[
                        { value: 'Approved', label: 'Approve & Activate' },
                        { value: 'RejectedForRework', label: 'Return for Rework' },
                      ]}
                    />
                    <TextArea
                      label={installDecision === 'Approved' ? 'Activation Note (optional)' : 'Rework Instructions (required)'}
                      value={installReviewNote}
                      onChange={setInstallReviewNote}
                      isRequired={installDecision !== 'Approved'}
                    />
                  </FormLayout>
                </VStack>
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={submittingInstall}
                  onClick={() => setReviewingInstallOrder(null)}
                />
                <Button
                  variant="primary"
                  label={installDecision === 'Approved' ? 'Approve & Activate' : 'Return for Rework'}
                  isLoading={submittingInstall}
                  onClick={() => void handleSubmitInstallReview()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <OrderWorkflowDrawer orderCode={drawerOrderCode} onClose={() => setDrawerOrderCode(null)} />
    </VStack>
  );
}
