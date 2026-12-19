/**
 * Reusable Astryx drawer rendering the 8-step order workflow timeline, Stage 1 & 2 payment confirmations,
 * Survey Reports (with Tech Lead repricing & 12.24% tax), Installation Reports, attachment downloads, and print actions.
 */
import { useEffect, useState } from 'react';
import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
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
import { getCustomerOrderWorkflow, getOrderWorkflow } from '../../services/orderWorkflowApi';
import type { OrderWorkflowView } from '../../types/nexus';
import {
  printInstallationReport,
  printSurveyReport,
  stripPricingFromNote,
} from '../../utils/printWorkflowReport';

export interface OrderWorkflowDrawerProps {
  orderCode: string | null;
  customerMode?: boolean;
  hidePricing?: boolean;
  onClose: () => void;
}

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp)$/i;

/** Renders an inline photo preview for image attachments, or a direct open button for PDFs. */
export function WorkflowAttachmentPreview({
  documentId,
  fileName,
}: {
  documentId: number;
  fileName?: string | null;
}) {
  const url = `/api/documents/${documentId}/download?inline=true`;
  const isImage = Boolean(fileName && IMAGE_EXT_REGEX.test(fileName));

  return (
    <VStack gap={2}>
      {isImage && (
        <Card variant="muted" padding={2}>
          <AspectRatio ratio={16 / 9} fit="contain">
            <img src={url} alt={fileName || 'Workflow attachment'} />
          </AspectRatio>
        </Card>
      )}
      <HStack gap={2} vAlign="center">
        <Link href={url} isExternalLink>
          {fileName ? `Open ${fileName}` : 'Open Attachment'}
        </Link>
      </HStack>
    </VStack>
  );
}

export function OrderWorkflowDrawer({
  orderCode,
  customerMode = false,
  hidePricing = false,
  onClose,
}: OrderWorkflowDrawerProps) {
  const toast = useToast();
  const [fetchState, setFetchState] = useState<{
    key: string | null;
    workflow: OrderWorkflowView | null;
    error: string | null;
  }>({ key: null, workflow: null, error: null });
  const requestKey = orderCode ? `${customerMode ? 'c' : 's'}:${orderCode}` : null;

  useEffect(() => {
    if (!orderCode || !requestKey) return;
    let active = true;
    const fetcher = customerMode ? getCustomerOrderWorkflow : getOrderWorkflow;
    fetcher(orderCode)
      .then((res) => {
        if (active) setFetchState({ key: requestKey, workflow: res, error: null });
      })
      .catch((err) => {
        if (active) {
          setFetchState({
            key: requestKey,
            workflow: null,
            error: err instanceof Error ? err.message : 'Unable to load order workflow.',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [customerMode, orderCode, requestKey]);

  const loading = Boolean(requestKey) && fetchState.key !== requestKey;
  const workflow = requestKey && fetchState.key === requestKey ? fetchState.workflow : null;
  const error = requestKey && fetchState.key === requestKey ? fetchState.error : null;

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  const handlePrintSurvey = (
    wf: OrderWorkflowView,
    report: OrderWorkflowView['surveyReports'][number],
  ) => {
    if (!printSurveyReport(wf, report, { hidePricing, hideAttachments: customerMode })) {
      toast({
        type: 'error',
        body: 'Pop-up blocked. Allow pop-ups for this site to print the survey report.',
      });
    }
  };

  const handlePrintInstallation = (
    wf: OrderWorkflowView,
    report: OrderWorkflowView['installationReports'][number],
  ) => {
    if (!printInstallationReport(wf, report, { hidePricing, hideAttachments: customerMode })) {
      toast({
        type: 'error',
        body: 'Pop-up blocked. Allow pop-ups for this site to print the installation report.',
      });
    }
  };

  return (
    <Drawer
      isOpen={Boolean(orderCode)}
      onOpenChange={handleOpenChange}
      label={orderCode ? `Order Workflow ${orderCode}` : 'Order Workflow'}
      width={660}
    >
      <Layout
        header={
          <DrawerHeader
            title={orderCode ? `Order ${orderCode}` : 'Order Workflow'}
            onOpenChange={handleOpenChange}
          />
        }
        content={
          <LayoutContent>
            {loading && (
              <HStack gap={2} vAlign="center">
                <Spinner size="md" label="Loading workflow..." />
                <Text type="supporting">Loading workflow details...</Text>
              </HStack>
            )}
            <ApiErrorBanner
              title="Failed to load workflow"
              error={error}
              onDismiss={() => setFetchState((prev) => ({ ...prev, error: null }))}
            />

            {workflow && (
              <VStack gap={5}>
                <Card padding={4}>
                  <VStack gap={3}>
                    <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                      <HStack gap={2} vAlign="center">
                        <CopyableId value={workflow.order.code} label="Order Code" />
                        <ServiceTypeToken type={workflow.order.request.type} />
                      </HStack>
                      <OrderStatusPill status={workflow.order.status} />
                    </HStack>
                    <MetadataList columns={2}>
                      <MetadataListItem label="Customer">{workflow.order.request.customerName}</MetadataListItem>
                      <MetadataListItem label="Plan & Lines">
                        {`${workflow.order.request.planName} (${workflow.order.request.connectionCount ?? 1} line)`}
                      </MetadataListItem>
                      <MetadataListItem label="Requested Equipment">
                        {workflow.requestedProductName || 'None selected'}
                      </MetadataListItem>
                      {!hidePricing && (
                        <>
                          <MetadataListItem label="Stage 1 Security Deposit">
                            {`${formatUsd(workflow.depositCollected)} / ${formatUsd(workflow.depositRequired)} (${workflow.depositStatus})`}
                          </MetadataListItem>
                          <MetadataListItem label="Stage 2 Post-Survey Charges">
                            {`${formatUsd(workflow.additionalChargePaid)} / ${formatUsd(workflow.additionalChargeTotal)} (Sub ${formatUsd(workflow.additionalChargeSubtotal)} + 12.24% tax ${formatUsd(workflow.additionalChargeTax)})`}
                          </MetadataListItem>
                        </>
                      )}
                      {workflow.order.accountId && (
                        <MetadataListItem label="Activated Account ID">
                          <CopyableId value={workflow.order.accountId} label="Account ID" />
                        </MetadataListItem>
                      )}
                    </MetadataList>
                  </VStack>
                </Card>

                {!hidePricing && (
                  <>
                    {/* Stage Payments */}
                    <VStack gap={2}>
                      <Heading level={3}>Stage Payments</Heading>
                      {workflow.stagePayments.length === 0 ? (
                        <Text type="supporting">No payments recorded.</Text>
                      ) : (
                        workflow.stagePayments.map((p) => (
                          <Section key={p.id} variant="muted" padding={3}>
                            <VStack gap={1.5}>
                              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                                <HStack gap={2} vAlign="center">
                                  <Token
                                    size="sm"
                                    color={p.stage === 'InitialDeposit' ? 'blue' : 'purple'}
                                    label={p.stage === 'InitialDeposit' ? 'Stage 1 · Deposit' : 'Stage 2 · Post-Survey'}
                                  />
                                  <Text weight="semibold" hasTabularNumbers>
                                    {formatUsd(p.amount)}
                                  </Text>
                                  <Text type="supporting">
                                    {p.method} · Ref {p.reference}
                                  </Text>
                                </HStack>
                                <Token
                                  size="sm"
                                  color={
                                    p.status === 'Confirmed'
                                      ? 'green'
                                      : p.status === 'Rejected'
                                        ? 'red'
                                        : 'orange'
                                  }
                                  label={p.status}
                                />
                              </HStack>
                              <Text type="supporting">
                                Submitted by {p.submittedBy} · <Timestamp value={p.submittedAt} format="date_time" />
                                {p.confirmedBy ? ` · Reviewed by ${p.confirmedBy}` : ''}
                              </Text>
                              {p.rejectionReason && (
                                <Text type="supporting">Rejection reason: {p.rejectionReason}</Text>
                              )}
                            </VStack>
                          </Section>
                        ))
                      )}
                    </VStack>

                    <Divider />
                  </>
                )}

                {/* Survey Reports */}
                <VStack gap={2}>
                  <Heading level={3}>Survey Reports</Heading>
                  {workflow.surveyReports.length === 0 ? (
                    <Text type="supporting">No survey report.</Text>
                  ) : (
                    workflow.surveyReports.map((r) => (
                      <Card key={r.id} padding={4}>
                        <VStack gap={3}>
                          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                            <HStack gap={2} vAlign="center">
                              <Text weight="semibold">Survey Report v{r.version}</Text>
                              <Token
                                size="sm"
                                color={
                                  r.decision === 'Approved'
                                    ? 'green'
                                    : r.decision === 'NotFeasible' || r.decision === 'RejectedForResurvey'
                                      ? 'red'
                                      : 'orange'
                                }
                                label={r.decision}
                              />
                            </HStack>
                            <HStack gap={2}>
                              <Button
                                size="sm"
                                variant="secondary"
                                label="Print Survey Report"
                                onClick={() => handlePrintSurvey(workflow, r)}
                              />
                            </HStack>
                          </HStack>
                          <Text type="supporting">
                            Surveyed by {r.surveyedBy} · <Timestamp value={r.surveyedAt} format="date_time" />
                            {r.reviewedBy ? ` · Tech Lead: ${r.reviewedBy}` : ''}
                          </Text>
                          {r.attachmentDocumentId && !customerMode && (
                            <WorkflowAttachmentPreview
                              documentId={r.attachmentDocumentId}
                              fileName={r.attachmentFileName}
                            />
                          )}
                          <MetadataList columns={1}>
                            <MetadataListItem label="Checks">
                              {`Distance: ${r.distanceOk ? 'OK' : 'Fail'}${r.distanceMeters != null ? ` (${r.distanceMeters}m)` : ''} · Server: ${r.serverAvailable ? 'OK' : 'Fail'}${r.landlineFeasible !== null ? ` · Landline: ${r.landlineFeasible ? 'OK' : 'Fail'}` : ''}`}
                            </MetadataListItem>
                            <MetadataListItem label="Recommended Equipment">
                              {r.recommendedProductName || 'None'}
                            </MetadataListItem>
                            {!hidePricing && (r.decision === 'Approved' ? (
                              <MetadataListItem label="Approved Survey Charges">
                                {`Equip ${formatUsd(r.approvedEquipmentFee)} + Materials ${formatUsd(r.approvedMaterialFee)} + Install ${formatUsd(r.approvedInstallationFee)} + Tax (12.24%) ${formatUsd(r.taxAmount)} = ${formatUsd(r.approvedAdditionalTotal)}`}
                              </MetadataListItem>
                            ) : (
                              (() => {
                                const proposedMatTotal = r.materials.reduce(
                                  (sum, m) => sum + Math.round(m.quantity * m.unitPrice * 100) / 100,
                                  0,
                                );
                                const proposedSubtotal =
                                  Math.round(
                                    (r.proposedEquipmentFee +
                                      proposedMatTotal +
                                      r.proposedInstallationFee) *
                                      100,
                                  ) / 100;
                                const statusLabel =
                                  r.decision === 'Pending'
                                    ? '(Pending Tech Lead review)'
                                    : `(${r.decision})`;
                                return (
                                  <MetadataListItem label="Proposed Charges">
                                    {`Equip ${formatUsd(r.proposedEquipmentFee)} + Materials ${formatUsd(proposedMatTotal)} + Install ${formatUsd(r.proposedInstallationFee)} = ${formatUsd(proposedSubtotal)} ${statusLabel}`}
                                  </MetadataListItem>
                                );
                              })()
                            ))}
                          </MetadataList>
                          {r.materials.length > 0 && (
                            <Section variant="muted" padding={3}>
                              <VStack gap={1}>
                                <Text type="eyebrow">MATERIALS ({r.materials.length})</Text>
                                {r.materials.map((m) => (
                                  <Text key={m.id} type="supporting">
                                    {hidePricing
                                      ? `• ${m.itemName}: ${r.decision === 'Approved' ? m.approvedQuantity : m.quantity} ${m.unit}`
                                      : r.decision === 'Approved'
                                        ? `• ${m.itemName} (${m.unit}): Proposed ${m.quantity} × ${formatUsd(m.unitPrice)} → Approved ${m.approvedQuantity} × ${formatUsd(m.approvedUnitPrice)} = ${formatUsd(m.approvedQuantity * m.approvedUnitPrice)}`
                                        : `• ${m.itemName} (${m.unit}): Proposed ${m.quantity} × ${formatUsd(m.unitPrice)} = ${formatUsd(m.quantity * m.unitPrice)}`}
                                  </Text>
                                ))}
                              </VStack>
                            </Section>
                          )}
                          {r.siteNotes && <Text type="supporting">Site notes: {r.siteNotes}</Text>}
                          {r.reviewNote && <Text type="supporting">Tech Lead note: {r.reviewNote}</Text>}
                        </VStack>
                      </Card>
                    ))
                  )}
                </VStack>

                <Divider />

                {/* Installation Reports */}
                <VStack gap={2}>
                  <Heading level={3}>Installation Reports</Heading>
                  {workflow.installationReports.length === 0 ? (
                    <Text type="supporting">No installation report.</Text>
                  ) : (
                    workflow.installationReports.map((r) => (
                      <Card key={r.id} padding={4}>
                        <VStack gap={3}>
                          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                            <HStack gap={2} vAlign="center">
                              <Text weight="semibold">Installation Report v{r.version}</Text>
                              <Token
                                size="sm"
                                color={
                                  r.decision === 'Approved'
                                    ? 'green'
                                    : r.decision === 'RejectedForRework'
                                      ? 'red'
                                      : 'orange'
                                }
                                label={r.decision}
                              />
                            </HStack>
                            <HStack gap={2}>
                              <Button
                                size="sm"
                                variant="secondary"
                                label="Print Installation Report"
                                onClick={() => handlePrintInstallation(workflow, r)}
                              />
                            </HStack>
                          </HStack>
                          <Text type="supporting">
                            Installed by {r.installedBy} · <Timestamp value={r.installedAt} format="date_time" />
                            {r.reviewedBy ? ` · Activated by Tech Lead: ${r.reviewedBy}` : ''}
                          </Text>
                          {r.attachmentDocumentId && !customerMode && (
                            <WorkflowAttachmentPreview
                              documentId={r.attachmentDocumentId}
                              fileName={r.attachmentFileName}
                            />
                          )}
                          <MetadataList columns={1}>
                            <MetadataListItem label="Installed Equipment">
                              {`${r.assignedProductName || 'None'} × ${r.equipmentQuantity}${r.serialNumber ? ` (S/N: ${r.serialNumber})` : ''}`}
                            </MetadataListItem>
                            <MetadataListItem label="Signal & Port">
                              {`${r.signalTestPassed ? 'PASSED' : 'FAILED'}${r.measuredSpeedKbps ? ` · ${r.measuredSpeedKbps} Kbps` : ''}${r.portOrLineCode ? ` · Port ${r.portOrLineCode}` : ''}`}
                            </MetadataListItem>
                            <MetadataListItem label="Customer Handover">
                              {`${r.customerRepresentative} (${r.customerAccepted ? 'Accepted' : 'Not accepted'})`}
                            </MetadataListItem>
                          </MetadataList>
                          {r.materials.length > 0 && (
                            <Section variant="muted" padding={3}>
                              <VStack gap={1}>
                                <Text type="eyebrow">MATERIALS DELIVERED ({r.materials.length})</Text>
                                {r.materials.map((m) => {
                                  const displayNote = hidePricing
                                    ? stripPricingFromNote(m.note)
                                    : m.note;
                                  return (
                                    <Text key={m.id} type="supporting">
                                      • {m.itemName}: {m.quantity} {m.unit}
                                      {displayNote ? ` (${displayNote})` : ''}
                                    </Text>
                                  );
                                })}
                              </VStack>
                            </Section>
                          )}
                          {r.handoverNote && <Text type="supporting">Handover note: {r.handoverNote}</Text>}
                          {r.reviewNote && <Text type="supporting">Tech Lead note: {r.reviewNote}</Text>}
                        </VStack>
                      </Card>
                    ))
                  )}
                </VStack>
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end">
              <Button variant="secondary" label="Close" onClick={onClose} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Drawer>
  );
}
