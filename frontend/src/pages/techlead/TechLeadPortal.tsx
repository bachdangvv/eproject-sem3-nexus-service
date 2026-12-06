/**
 * Tech Lead workspace portal covering Step 5 (Survey Report review & post-survey repricing with 12.24% tax),
 * Step 8 (Installation Report acceptance & Connection activation), Overdue lifecycle controls, orders, and plan changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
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
import { SERVICE_TAX_RATE } from '../../data/tariffs';
import { useClientPagination } from '../../hooks/useClientPagination';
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

type WorkflowQueueRow = OrderWorkflowView & Record<string, unknown> & { code: string };

const USD_AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;

function parseNonNegativeUsd(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !USD_AMOUNT_REGEX.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parseNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function isSurveyFeasible(r: SurveyReportView): boolean {
  return r.distanceOk && r.serverAvailable && r.landlineFeasible !== false;
}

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

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const [prevSection, setPrevSection] = useState<TechLeadSection>(section);
  if (prevSection !== section) {
    setPrevSection(section);
    setError(null);
    setQueue([]);
    setSectionCount(null);
  }

  const loadQueue = useCallback(async () => {
    if (section !== 'surveys' && section !== 'activations') return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await getTechLeadWorkflowQueue(section);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setQueue(data);
      setSectionCount(data.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load Tech Lead queue.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [section]);

  useEffect(() => {
    if (section !== 'surveys' && section !== 'activations') return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadQueue();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [loadQueue, refreshTrigger, section]);

  const queueRows: WorkflowQueueRow[] = useMemo(
    () => queue.map((wf) => ({ ...wf, code: wf.order.code })),
    [queue],
  );
  const queuePagination = useClientPagination(queueRows, {
    defaultPageSize: 10,
    resetKey: section,
  });

  const handlePrintSurvey = useCallback(
    (wf: OrderWorkflowView, report: SurveyReportView) => {
      if (!printSurveyReport(wf, report)) {
        toast({
          type: 'error',
          body: 'Pop-up blocked. Allow pop-ups for this site to print the survey report.',
        });
      }
    },
    [toast],
  );

  const handlePrintInstallation = useCallback(
    (wf: OrderWorkflowView, report: OrderWorkflowView['installationReports'][number]) => {
      if (!printInstallationReport(wf, report)) {
        toast({
          type: 'error',
          body: 'Pop-up blocked. Allow pop-ups for this site to print the installation report.',
        });
      }
    },
    [toast],
  );

  const openSurveyModal = (wf: OrderWorkflowView) => {
    const latest = wf.surveyReports[wf.surveyReports.length - 1];
    if (!latest) return;
    setReviewingSurveyOrder(wf);
    setSurveyDecision(isSurveyFeasible(latest) ? 'Approved' : 'NotFeasible');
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
  const latestReviewFeasible = latestReviewSurvey ? isSurveyFeasible(latestReviewSurvey) : false;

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
    if (surveyDecision === 'Approved' && !isSurveyFeasible(latestReviewSurvey)) {
      setSurveyReviewError(
        'Cannot approve while Distance, Server, or required Dial-Up Landline check is FAIL.',
      );
      return;
    }
    if (surveyDecision !== 'Approved' && !surveyReviewNote.trim()) {
      setSurveyReviewError('Please enter a reason or instructions before submitting this decision.');
      return;
    }

    let parsedEquipFee = 0;
    let parsedInstallFee = 0;
    let materialsPayload:
      | Array<{ id: number; approvedQuantity: number; approvedUnitPrice: number }>
      | undefined;

    if (surveyDecision === 'Approved') {
      const equip = parseNonNegativeUsd(approvedEquipFee);
      if (equip === null) {
        setSurveyReviewError('Approved Equipment Surcharge must be a valid non-negative USD amount (up to 2 decimals).');
        return;
      }
      const install = parseNonNegativeUsd(approvedInstallFee);
      if (install === null) {
        setSurveyReviewError('Approved Installation Fee must be a valid non-negative USD amount (up to 2 decimals).');
        return;
      }
      parsedEquipFee = equip;
      parsedInstallFee = install;

      materialsPayload = [];
      for (const m of latestReviewSurvey.materials) {
        const edit = materialEdits[m.id];
        const qty = parseNonNegativeNumber(edit?.qty ?? String(m.approvedQuantity));
        if (qty === null) {
          setSurveyReviewError(`Approved quantity for "${m.itemName}" must be a valid non-negative number.`);
          return;
        }
        const price = parseNonNegativeUsd(edit?.price ?? String(m.approvedUnitPrice));
        if (price === null) {
          setSurveyReviewError(`Approved unit price for "${m.itemName}" must be a valid non-negative USD amount (up to 2 decimals).`);
          return;
        }
        materialsPayload.push({
          id: m.id,
          approvedQuantity: qty,
          approvedUnitPrice: price,
        });
      }
    }

    setSubmittingSurvey(true);
    setSurveyReviewError(null);
    try {
      await reviewSurveyReport(reviewingSurveyOrder.order.code, {
        decision: surveyDecision,
        approvedEquipmentFee: parsedEquipFee,
        approvedInstallationFee: parsedInstallFee,
        reviewNote: surveyReviewNote.trim() || null,
        materials: materialsPayload,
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
    if (installDecision === 'RejectedForRework' && !installReviewNote.trim()) {
      setInstallReviewError('Please enter rework instructions before returning this installation.');
      return;
    }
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

  const queueColumns: TableColumn<WorkflowQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(215),
      renderCell: (wf) => (
        <VStack gap={1}>
          <CopyableId value={wf.order.code} label="Order Code" />
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <ServiceTypeToken type={wf.order.request.type} />
            <OrderStatusPill status={wf.order.status} />
          </HStack>
        </VStack>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Plan',
      width: proportional(1.4, { minWidth: 200 }),
      renderCell: (wf) => (
        <VStack gap={0.5}>
          <Text weight="medium">{wf.order.request.customerName}</Text>
          <Text type="supporting">{wf.order.request.address}</Text>
          <Text type="supporting" hasTabularNumbers>
            {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1} · Deposit ${formatUsd(wf.depositCollected)}/${formatUsd(wf.depositRequired)}`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'details',
      header: section === 'surveys' ? 'Survey Findings & Surcharges' : 'Installation & Handover',
      width: proportional(1.7, { minWidth: 240 }),
      renderCell: (wf) => {
        if (section === 'surveys') {
          const latestSurvey = wf.surveyReports[wf.surveyReports.length - 1];
          if (!latestSurvey) return <Text type="supporting">No survey report</Text>;
          return (
            <VStack gap={0.5}>
              <Text weight="medium">
                {`Survey v${latestSurvey.version} by ${latestSurvey.surveyedBy}`}
              </Text>
              <Text type="supporting">
                {`Distance ${latestSurvey.distanceOk ? 'OK' : 'FAIL'}${latestSurvey.distanceMeters != null ? ` (${latestSurvey.distanceMeters}m)` : ''} · Server ${latestSurvey.serverAvailable ? 'OK' : 'FAIL'}${latestSurvey.landlineFeasible !== null ? ` · Landline ${latestSurvey.landlineFeasible ? 'OK' : 'FAIL'}` : ''}`}
              </Text>
              <Text type="supporting" hasTabularNumbers>
                {`Equip ${formatUsd(latestSurvey.proposedEquipmentFee)} · Install ${formatUsd(latestSurvey.proposedInstallationFee)} · ${latestSurvey.materials.length} material(s)`}
              </Text>
            </VStack>
          );
        }
        const latestInstall = wf.installationReports[wf.installationReports.length - 1];
        if (!latestInstall) return <Text type="supporting">No installation report</Text>;
        return (
          <VStack gap={0.5}>
            <Text weight="medium">
              {`Installation v${latestInstall.version} by ${latestInstall.installedBy}`}
            </Text>
            <Text type="supporting">
              {`Equipment: ${latestInstall.assignedProductName || 'None'} × ${latestInstall.equipmentQuantity}${latestInstall.serialNumber ? ` (S/N ${latestInstall.serialNumber})` : ''}`}
            </Text>
            <Text type="supporting">
              {`Signal ${latestInstall.signalTestPassed ? 'PASSED' : 'FAILED'}${latestInstall.measuredSpeedKbps ? ` (${latestInstall.measuredSpeedKbps} Kbps)` : ''} · Rep: ${latestInstall.customerRepresentative}`}
            </Text>
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(310),
      align: 'end',
      renderCell: (wf) => {
        const latestSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        const latestInstall = wf.installationReports[wf.installationReports.length - 1];
        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="wrap">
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
                  onClick={() => handlePrintSurvey(wf, latestSurvey)}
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
                  onClick={() => handlePrintInstallation(wf, latestInstall)}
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
        );
      },
    },
  ];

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
            <Card padding={4}>
              <VStack gap={3}>
                <Table<WorkflowQueueRow>
                  aria-label={section === 'surveys' ? 'Pending Survey Reviews' : 'Pending Installation Activations'}
                  idKey="code"
                  density="compact"
                  dividers="rows"
                  columns={queueColumns}
                  data={queuePagination.paginatedItems}
                  rowIndexStart={queuePagination.rowIndexStart}
                  rowCount={queuePagination.totalItems}
                />
                <TablePaginationFooter
                  page={queuePagination.page}
                  pageSize={queuePagination.pageSize}
                  totalItems={queuePagination.totalItems}
                  onPageChange={queuePagination.setPage}
                  onPageSizeChange={queuePagination.setPageSize}
                  label={section === 'surveys' ? 'Survey review pagination' : 'Activation review pagination'}
                />
              </VStack>
            </Card>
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
                      <Text type="supporting">
                        Recommended Equipment: {latestReviewSurvey.recommendedProductName || 'No equipment required'}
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

                  {!latestReviewFeasible && (
                    <Banner
                      status="warning"
                      container="card"
                      collapsible={false}
                      title="Technical feasibility check failed"
                      description="Cannot approve while Distance, Server, or required Dial-Up Landline check is FAIL. Return for re-survey or mark Not Feasible."
                    />
                  )}

                  <FormLayout>
                    <Selector
                      label="Decision"
                      value={surveyDecision}
                      onChange={(val) =>
                        setSurveyDecision(val as 'Approved' | 'RejectedForResurvey' | 'NotFeasible')
                      }
                      options={
                        latestReviewFeasible
                          ? [
                              { value: 'Approved', label: 'Approve & Send to Billing' },
                              { value: 'RejectedForResurvey', label: 'Return for Re-Survey' },
                              { value: 'NotFeasible', label: 'Not Feasible' },
                            ]
                          : [
                              { value: 'RejectedForResurvey', label: 'Return for Re-Survey' },
                              { value: 'NotFeasible', label: 'Not Feasible' },
                            ]
                      }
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
                                      setMaterialEdits((prev) => {
                                        const current = prev[m.id] ?? {
                                          qty: String(m.approvedQuantity),
                                          price: String(m.approvedUnitPrice),
                                        };
                                        return { ...prev, [m.id]: { ...current, qty: v } };
                                      })
                                    }
                                  />
                                  <TextInput
                                    label="Approved Unit Price ($)"
                                    inputMode="decimal"
                                    value={edit.price}
                                    onChange={(v) =>
                                      setMaterialEdits((prev) => {
                                        const current = prev[m.id] ?? {
                                          qty: String(m.approvedQuantity),
                                          price: String(m.approvedUnitPrice),
                                        };
                                        return { ...prev, [m.id]: { ...current, price: v } };
                                      })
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
