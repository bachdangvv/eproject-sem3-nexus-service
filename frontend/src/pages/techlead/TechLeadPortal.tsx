import { useCallback, useEffect, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ActionIconButton } from '../../components/ActionIconButton';
import {
  ApiErrorBanner,
  CopyableId,
  formatUsd,
  OrderStatusPill,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { WorkflowReportsDialog } from '../../components/WorkflowReportsDialog';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import {
  activateInstalledOrder,
  getSurveyEvidenceUrl,
  getWorkflowOrders,
  reviewSiteSurvey,
} from '../../services/workflowApi';
import {
  ApiError,
  CABLE_DISTANCE_TIERS,
  type EquipmentStockView,
  type OrderWorkflowView,
} from '../../types/nexus';
import { TechnicalEquipmentSection } from '../technical/TechnicalEquipmentSection';

export type TechLeadSection = 'reviews' | 'activations' | 'equipment';

type WorkflowRow = OrderWorkflowView & Record<string, unknown>;

const SECTION_META: Record<
  TechLeadSection,
  { title: string; token: string; subtitle: string; countLabel: string }
> = {
  reviews: {
    title: 'Site Survey Confirmations & Equipment Allocation',
    token: 'Survey Reviews',
    subtitle:
      'Inspect technical site survey photos, confirm cable/material surcharge for Billing, and issue hardware from stock.',
    countLabel: 'awaiting review',
  },
  activations: {
    title: 'Network Activation Queue',
    token: 'Activations',
    subtitle:
      'Verify completed installation reports and Billing surcharge settlement, then activate customer connections.',
    countLabel: 'installed',
  },
  equipment: {
    title: 'Equipment Stock & Ledger',
    token: 'Equipment',
    subtitle: 'Monitor stock availability, issued hardware assignments, and stock movement ledger.',
    countLabel: 'items',
  },
};

export function TechLeadPortal({ section }: { section: TechLeadSection }): JSX.Element {
  const toast = useToast();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [orders, setOrders] = useState<OrderWorkflowView[]>([]);
  const [equipment, setEquipment] = useState<EquipmentStockView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [equipmentCount, setEquipmentCount] = useState<number | null>(null);

  // Review Dialog state
  const [reviewTarget, setReviewTarget] = useState<OrderWorkflowView | null>(null);
  const [confirmedTier, setConfirmedTier] = useState('NONE');
  const [materialFee, setMaterialFee] = useState('0');
  const [productId, setProductId] = useState('none');
  const [serialNumber, setSerialNumber] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [activatingCode, setActivatingCode] = useState<string | null>(null);
  const [reportCode, setReportCode] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (section === 'equipment') {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const targetStatus = section === 'reviews' ? 'SurveySubmitted' : 'Installed';
      const [orderData, eqData] = await Promise.all([
        getWorkflowOrders({ status: targetStatus }),
        section === 'reviews' ? getTechnicalEquipment() : Promise.resolve([]),
      ]);
      setOrders(orderData);
      if (section === 'reviews') setEquipment(eqData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load Tech-Lead queue.');
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData, refreshTrigger]);

  const openReviewModal = (order: OrderWorkflowView) => {
    setReviewTarget(order);
    setConfirmedTier(order.survey?.cableDistanceTier || 'NONE');
    setMaterialFee('0');
    setProductId('none');
    setSerialNumber('');
    setReviewNotes('');
    setReviewError(null);
  };

  async function handleReviewDecision(approved: boolean) {
    if (!reviewTarget) return;
    if (!approved && !reviewNotes.trim()) {
      setReviewError('Enter a clear rejection reason when rejecting a survey.');
      return;
    }
    const matFee = Number(materialFee || '0');
    if (approved && (Number.isNaN(matFee) || matFee < 0)) {
      setReviewError('Additional material fee must be 0 or greater.');
      return;
    }

    setReviewBusy(true);
    setReviewError(null);
    try {
      const updated = await reviewSiteSurvey(reviewTarget.code, {
        approved,
        confirmedCableTier: confirmedTier,
        additionalMaterialFee: approved ? matFee : 0,
        productId: approved && productId !== 'none' ? Number(productId) : null,
        serialNumber: approved && productId !== 'none' ? serialNumber.trim() || null : null,
        reviewNotes: reviewNotes.trim() || undefined,
      });
      toast({
        body: approved
          ? `Approved ${updated.code}: Surcharge ${formatUsd(updated.surchargeTotalAmount)} sent to Billing & hardware allocated.`
          : `Rejected ${updated.code} as Not Feasible.`,
      });
      setReviewTarget(null);
      await loadData();
    } catch (err) {
      setReviewError(err instanceof ApiError ? err.message : 'Unable to submit review decision.');
    } finally {
      setReviewBusy(false);
    }
  }

  async function handleActivate(order: OrderWorkflowView) {
    setActivatingCode(order.code);
    setError(null);
    try {
      const updated = await activateInstalledOrder(order.code);
      toast({
        body: `Activated network for ${updated.code} → Account ID ${updated.accountId || 'issued'}.`,
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to activate network.');
    } finally {
      setActivatingCode(null);
    }
  }

  const tierFee = CABLE_DISTANCE_TIERS.find((t) => t.value === confirmedTier)?.fee ?? 0;
  const matNum = Math.max(0, Number(materialFee || '0') || 0);
  const previewSubtotal = Math.round((tierFee + matNum) * 100) / 100;
  const previewTax = Math.round(previewSubtotal * 0.1224 * 100) / 100;
  const previewTotal = Math.round((previewSubtotal + previewTax) * 100) / 100;

  const meta = SECTION_META[section];
  const rows = orders as WorkflowRow[];
  const pagination = useClientPagination(rows, { resetKey: section });

  const columns: TableColumn<WorkflowRow>[] = [
    {
      key: 'code',
      header: 'Order ID',
      width: pixel(185),
      renderCell: (row) => <CopyableId value={row.code} label="Order ID" />,
    },
    {
      key: 'customer',
      header: 'Customer & Site',
      width: proportional(1.4),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">
            {row.address} · City {row.cityCode}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Service',
      width: proportional(1.1),
      renderCell: (row) => (
        <VStack gap={1}>
          <Text>
            {row.planName} × {row.connectionCount}
          </Text>
          <ServiceTypeToken type={row.serviceType} />
        </VStack>
      ),
    },
    {
      key: 'details',
      header: section === 'reviews' ? 'Survey Summary' : 'Installation & Surcharge',
      width: proportional(1.5),
      renderCell: (row) =>
        section === 'reviews' ? (
          <VStack gap={0.5}>
            <Text weight="semibold">
              {row.survey?.isSiteSuitable ? 'Site Suitable' : 'Unsuitable Site'} ·{' '}
              {row.survey?.needsExtraCable
                ? `${row.survey.cableDistanceTier} (${row.survey.estimatedCableMeters}m)`
                : 'No extra cable'}
            </Text>
            <Text type="supporting">
              Proposed fee: {formatUsd(row.survey?.proposedCableFee ?? 0)} · By {row.survey?.surveyedBy}
            </Text>
          </VStack>
        ) : (
          <VStack gap={0.5}>
            <Text weight="semibold">
              {row.installation?.reportCode} · {row.installation?.signalTestResult}
            </Text>
            <Text type="supporting">
              Surcharge: {formatUsd(row.surchargeTotalAmount)}{' '}
              {row.surchargeTotalAmount > 0 ? (row.surchargePaid ? '· Paid' : '· Awaiting Billing') : '· None'}
            </Text>
          </VStack>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(165),
      renderCell: (row) => <OrderStatusPill status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(110),
      align: 'end',
      renderCell: (row) => (
        <HStack gap={1.5} hAlign="end" wrap="nowrap">
          <ActionIconButton
            action="reports"
            variant="secondary"
            label="View & Print Reports"
            onClick={() => setReportCode(row.code)}
          />
          {section === 'reviews' ? (
            <ActionIconButton
              action="review"
              variant="primary"
              label="Review & Issue Equipment"
              onClick={() => openReviewModal(row)}
            />
          ) : (
            <ActionIconButton
              action="activate"
              variant="primary"
              label="Activate Network"
              isLoading={activatingCode === row.code}
              isDisabled={activatingCode !== null || (row.surchargeTotalAmount > 0 && !row.surchargePaid)}
              tooltip={
                row.surchargeTotalAmount > 0 && !row.surchargePaid
                  ? 'Billing must collect the post-survey surcharge before activating network.'
                  : 'Activate Network'
              }
              onClick={() => void handleActivate(row)}
            />
          )}
        </HStack>
      ),
    },
  ];

  const badgeCount = section === 'equipment' ? equipmentCount : orders.length;

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4}>
          <VStack gap={1}>
            <HStack gap={2} vAlign="center">
              <Token size="sm" color="blue" label="Tech-Lead" />
              <Token size="sm" color="purple" label={meta.token} />
            </HStack>
            <Heading level={1}>{meta.title}</Heading>
            <Text type="supporting">{meta.subtitle}</Text>
          </VStack>

          <HStack gap={3} vAlign="center">
            <Badge
              variant="neutral"
              label={badgeCount !== null ? `${badgeCount} ${meta.countLabel}` : '...'}
            />
            <Button
              size="sm"
              variant="secondary"
              label="Refresh"
              onClick={() => setRefreshTrigger((prev) => prev + 1)}
            />
          </HStack>
        </HStack>
      </Card>

      {section === 'equipment' ? (
        <TechnicalEquipmentSection
          refreshTrigger={refreshTrigger}
          onCountChange={setEquipmentCount}
          onRefreshingChange={() => {}}
        />
      ) : (
        <Card padding={6}>
          <VStack gap={4}>
            <ApiErrorBanner title="Tech-Lead error" error={error} onDismiss={() => setError(null)} />

            {loading && orders.length === 0 ? (
              <Center padding={6}>
                <Spinner size="lg" label="Loading Tech-Lead queue..." />
              </Center>
            ) : (
              <>
                <Table<WorkflowRow>
                  aria-label="Tech-Lead Workflow Table"
                  density="compact"
                  dividers="rows"
                  idKey="code"
                  columns={columns}
                  data={pagination.paginatedItems}
                  rowIndexStart={pagination.rowIndexStart}
                  rowCount={pagination.totalItems}
                  emptyState={
                    <EmptyState
                      title={
                        section === 'reviews'
                          ? 'No surveys pending Tech-Lead confirmation'
                          : 'No installed orders awaiting activation'
                      }
                      description={
                        section === 'reviews'
                          ? 'Site surveys submitted by Technical with photo evidence will appear here.'
                          : 'Orders whose installation is complete appear here for final network activation.'
                      }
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
                  label="Tech-Lead queue pagination"
                />
              </>
            )}
          </VStack>
        </Card>
      )}

      {/* Survey Review Dialog */}
      <Dialog
        isOpen={!!reviewTarget}
        onOpenChange={(open) => {
          if (!open && !reviewBusy) setReviewTarget(null);
        }}
        purpose="form"
        width={680}
      >
        <Layout
          header={
            <DialogHeader
              title={reviewTarget ? `Confirm Survey & Issue Hardware · ${reviewTarget.code}` : 'Review Survey'}
              subtitle="Verify site evidence photo, confirm post-survey cable/material surcharge for Billing, and allocate hardware."
              onOpenChange={(open) => {
                if (!open && !reviewBusy) setReviewTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {reviewTarget && (
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Review error"
                    error={reviewError}
                    onDismiss={() => setReviewError(null)}
                  />
                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer">
                      {reviewTarget.customerName} ({reviewTarget.customerCode})
                    </MetadataListItem>
                    <MetadataListItem label="Lines Required">
                      {reviewTarget.connectionCount} line(s) · {reviewTarget.planName}
                    </MetadataListItem>
                    <MetadataListItem label="Surveyed By">
                      {reviewTarget.survey?.surveyedBy}
                    </MetadataListItem>
                    <MetadataListItem label="Site Suitable">
                      {reviewTarget.survey?.isSiteSuitable ? 'Yes' : 'No (Not suitable)'}
                    </MetadataListItem>
                  </MetadataList>

                  {reviewTarget.survey?.surveyNotes && (
                    <Text type="supporting">Survey Notes: {reviewTarget.survey.surveyNotes}</Text>
                  )}

                  {reviewTarget.survey?.hasEvidenceImage && (
                    <VStack gap={1.5}>
                      <Text weight="semibold">
                        Site Evidence Photo ({reviewTarget.survey.evidenceFileName || 'evidence'})
                      </Text>
                      <img
                        src={getSurveyEvidenceUrl(reviewTarget.code)}
                        alt={`Survey evidence for ${reviewTarget.code}`}
                        style={{
                          maxWidth: '100%',
                          maxHeight: 240,
                          objectFit: 'contain',
                          borderRadius: 8,
                          border: '1px solid #e5e5e5',
                        }}
                      />
                    </VStack>
                  )}

                  <FormLayout>
                    <Selector
                      label="Confirmed Cable Distance Tier"
                      value={confirmedTier}
                      onChange={setConfirmedTier}
                      options={CABLE_DISTANCE_TIERS.map((t) => ({
                        value: t.value,
                        label: t.label,
                      }))}
                    />
                    <TextInput
                      label="Additional Material Fee ($)"
                      value={materialFee}
                      onChange={setMaterialFee}
                      inputMode="decimal"
                      description="Optional extra poles, conduits, or outdoor patch materials."
                    />

                    <Banner
                      status="info"
                      container="section"
                      collapsible={false}
                      title={`Post-Survey Surcharge for Billing: ${formatUsd(previewTotal)}`}
                      description={`Cable ${formatUsd(tierFee)} + Material ${formatUsd(matNum)} = ${formatUsd(previewSubtotal)} + 12.24% Tax (${formatUsd(previewTax)})`}
                    />

                    <Selector
                      label="Issue Equipment from Stock"
                      value={productId}
                      onChange={setProductId}
                      options={[
                        { value: 'none', label: 'None (Customer-provided / No hardware)' },
                        ...equipment
                          .filter((e) => e.active)
                          .map((e) => ({
                            value: String(e.id),
                            label: `${e.name} · ${e.quantityInStock} in stock`,
                          })),
                      ]}
                    />

                    {productId !== 'none' && (
                      <TextInput
                        label="Hardware Serial Number (optional)"
                        value={serialNumber}
                        onChange={setSerialNumber}
                        placeholder="e.g. SN-ONT-2026-0142"
                      />
                    )}

                    <TextArea
                      label="Tech-Lead Review Notes (required if rejecting)"
                      value={reviewNotes}
                      onChange={setReviewNotes}
                      placeholder="Approval remarks, equipment pick-up instructions, or rejection reason..."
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
                  isDisabled={reviewBusy}
                  onClick={() => setReviewTarget(null)}
                />
                <Button
                  variant="secondary"
                  label="Reject (Not Feasible)"
                  isDisabled={reviewBusy}
                  onClick={() => void handleReviewDecision(false)}
                />
                <Button
                  variant="primary"
                  label="Approve & Issue Hardware"
                  isLoading={reviewBusy}
                  onClick={() => void handleReviewDecision(true)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <WorkflowReportsDialog
        orderCode={reportCode}
        isOpen={reportCode !== null}
        onClose={() => setReportCode(null)}
      />
    </VStack>
  );
}
