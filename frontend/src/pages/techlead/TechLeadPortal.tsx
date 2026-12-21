/**
 * Tech Lead workspace portal covering Step 5 (Survey Report technical review),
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
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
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
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { RoutePath, useRouter } from '../../router/router';
import {
  getTechLeadWorkflowQueue,
  reviewInstallationReport,
  reviewSurveyReport,
} from '../../services/orderWorkflowApi';
import type { OrderWorkflowView, SurveyReportView } from '../../types/nexus';
import {
  printInstallationReport,
  printSurveyReport,
  stripPricingFromNote,
} from '../../utils/printWorkflowReport';
import { OrderWorkflowDrawer, WorkflowAttachmentPreview } from '../shared/OrderWorkflowDrawer';
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { TechnicalLifecycleSection } from '../technical/TechnicalLifecycleSection';

export type TechLeadSection = 'surveys' | 'activations' | 'lifecycle' | 'plan-changes';

type ReviewStageFilter = 'ALL' | 'survey' | 'activation';

type WorkflowQueueRow = OrderWorkflowView &
  Record<string, unknown> & {
    code: string;
    reviewKind: 'survey' | 'activation';
  };

function isSurveyFeasible(r: SurveyReportView): boolean {
  return r.distanceOk && r.serverAvailable && r.landlineFeasible !== false;
}

const SECTION_META: Record<
  TechLeadSection,
  { title: string; tokenLabel: string; singularLabel: string; pluralLabel: string }
> = {
  surveys: {
    title: 'Review Queue',
    tokenLabel: 'Reviews',
    singularLabel: 'pending review',
    pluralLabel: 'pending reviews',
  },
  activations: {
    title: 'Review Queue',
    tokenLabel: 'Reviews',
    singularLabel: 'pending review',
    pluralLabel: 'pending reviews',
  },
  lifecycle: {
    title: 'Connections',
    tokenLabel: 'Lifecycle',
    singularLabel: 'connection',
    pluralLabel: 'connections',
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
  const [surveyQueue, setSurveyQueue] = useState<OrderWorkflowView[]>([]);
  const [activationQueue, setActivationQueue] = useState<OrderWorkflowView[]>([]);
  const [reviewFilter, setReviewFilter] = useState<ReviewStageFilter>(
    section === 'activations' ? 'activation' : 'ALL',
  );
  const [reviewSearch, setReviewSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sectionCount, setSectionCount] = useState<number | null>(null);
  const [drawerOrderCode, setDrawerOrderCode] = useState<string | null>(null);

  const [reviewingSurveyOrder, setReviewingSurveyOrder] = useState<OrderWorkflowView | null>(null);
  const [surveyDecision, setSurveyDecision] = useState<'Approved' | 'RejectedForResurvey' | 'NotFeasible'>('Approved');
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
  const submittingSurveyRef = useRef(false);
  const submittingInstallRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const isReviewQueueSection = section === 'surveys' || section === 'activations';
  const [prevSection, setPrevSection] = useState<TechLeadSection>(section);
  if (prevSection !== section) {
    setPrevSection(section);
    setError(null);
    setLoading(false);
    if (section === 'activations') {
      setReviewFilter('activation');
    } else if (section === 'surveys') {
      if (prevSection !== 'activations') {
        setReviewFilter('ALL');
      }
    } else {
      setSectionCount(null);
    }
  }

  const loadQueue = useCallback(async () => {
    if (!isReviewQueueSection) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const [surveys, activations] = await Promise.all([
        getTechLeadWorkflowQueue('surveys'),
        getTechLeadWorkflowQueue('activations'),
      ]);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setSurveyQueue(surveys);
      setActivationQueue(activations);
      setSectionCount(surveys.length + activations.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load Tech Lead review queue.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isReviewQueueSection]);

  useEffect(() => {
    if (!isReviewQueueSection) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadQueue();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [loadQueue, refreshTrigger, isReviewQueueSection]);

  const combinedQueueRows = useMemo<WorkflowQueueRow[]>(() => {
    const rows: WorkflowQueueRow[] = [];
    const seen = new Set<string>();
    for (const wf of surveyQueue) {
      if (seen.has(wf.order.code)) continue;
      seen.add(wf.order.code);
      rows.push({ ...wf, code: wf.order.code, reviewKind: 'survey' });
    }
    for (const wf of activationQueue) {
      if (seen.has(wf.order.code)) continue;
      seen.add(wf.order.code);
      rows.push({ ...wf, code: wf.order.code, reviewKind: 'activation' });
    }
    return rows;
  }, [surveyQueue, activationQueue]);

  const filteredQueueRows = useMemo<WorkflowQueueRow[]>(() => {
    const needle = reviewSearch.trim().toLowerCase();
    return combinedQueueRows.filter((row) => {
      if (reviewFilter !== 'ALL' && row.reviewKind !== reviewFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        row.code.toLowerCase().includes(needle) ||
        row.order.request.customerName.toLowerCase().includes(needle) ||
        row.order.request.address.toLowerCase().includes(needle) ||
        row.order.request.planName.toLowerCase().includes(needle)
      );
    });
  }, [combinedQueueRows, reviewFilter, reviewSearch]);

  const queuePagination = useClientPagination(filteredQueueRows, {
    defaultPageSize: 10,
    resetKey: `${reviewFilter}::${reviewSearch.trim().toLowerCase()}`,
  });

  const handlePrintSurvey = useCallback(
    (wf: OrderWorkflowView, report: SurveyReportView) => {
      if (!printSurveyReport(wf, report, { hidePricing: true })) {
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
      if (!printInstallationReport(wf, report, { hidePricing: true })) {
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

  const handleSubmitSurveyReview = async () => {
    if (
      !reviewingSurveyOrder ||
      !latestReviewSurvey ||
      submittingSurveyRef.current ||
      submittingSurvey
    ) {
      return;
    }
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

    submittingSurveyRef.current = true;
    setSubmittingSurvey(true);
    setSurveyReviewError(null);
    try {
      await reviewSurveyReport(reviewingSurveyOrder.order.code, {
        decision: surveyDecision,
        approvedEquipmentFee: surveyDecision === 'Approved' ? latestReviewSurvey.proposedEquipmentFee : 0,
        approvedInstallationFee: surveyDecision === 'Approved' ? latestReviewSurvey.proposedInstallationFee : 0,
        reviewNote: surveyReviewNote.trim() || null,
      });
      if (!isMountedRef.current) return;
      toast({
        body:
          surveyDecision === 'Approved'
            ? `Approved ${reviewingSurveyOrder.order.code}. Sent to Billing.`
            : `Updated ${reviewingSurveyOrder.order.code} -> ${surveyDecision}.`,
      });
      setReviewingSurveyOrder(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      if (!isMountedRef.current) return;
      setSurveyReviewError(err instanceof Error ? err.message : 'Unable to submit survey review.');
    } finally {
      submittingSurveyRef.current = false;
      if (isMountedRef.current) {
        setSubmittingSurvey(false);
      }
    }
  };

  const handleSubmitInstallReview = async () => {
    if (!reviewingInstallOrder || submittingInstallRef.current || submittingInstall) return;
    if (installDecision === 'RejectedForRework' && !installReviewNote.trim()) {
      setInstallReviewError('Please enter rework instructions before returning this installation.');
      return;
    }
    submittingInstallRef.current = true;
    setSubmittingInstall(true);
    setInstallReviewError(null);
    try {
      const updated = await reviewInstallationReport(reviewingInstallOrder.order.code, {
        decision: installDecision,
        reviewNote: installReviewNote.trim() || null,
      });
      if (!isMountedRef.current) return;
      toast({
        body:
          installDecision === 'Approved'
            ? `Activated ${updated.order.code} · Account ID ${updated.order.accountId ?? ''}`
            : `Returned ${updated.order.code} to Technical for installation rework.`,
      });
      setReviewingInstallOrder(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err) {
      if (!isMountedRef.current) return;
      setInstallReviewError(err instanceof Error ? err.message : 'Unable to submit installation review.');
    } finally {
      submittingInstallRef.current = false;
      if (isMountedRef.current) {
        setSubmittingInstall(false);
      }
    }
  };

  const queueColumns: TableColumn<WorkflowQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(215),
      renderCell: (wf) => (
        <VStack gap={1} hAlign="start">
          <CopyableId value={wf.order.code} label="Order Code" />
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <ServiceTypeToken type={wf.order.request.type} />
            <OrderStatusPill status={wf.order.status} />
          </HStack>
        </VStack>
      ),
    },
    {
      key: 'reviewKind',
      header: 'Review',
      width: pixel(125),
      renderCell: (wf) => (
        <Token
          size="sm"
          color={wf.reviewKind === 'survey' ? 'blue' : 'purple'}
          label={wf.reviewKind === 'survey' ? 'Survey' : 'Activation'}
        />
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Plan',
      width: proportional(1.3, { minWidth: 185 }),
      renderCell: (wf) => (
        <VStack gap={0.5}>
          <Text weight="medium">{wf.order.request.customerName}</Text>
          <Text type="supporting">{wf.order.request.address}</Text>
          <Text type="supporting" hasTabularNumbers>
            {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1}`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'details',
      header: 'Report Summary',
      width: proportional(1.6, { minWidth: 220 }),
      renderCell: (wf) => {
        if (wf.reviewKind === 'survey') {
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
              <Text type="supporting">
                {`Equipment: ${latestSurvey.recommendedProductName || 'None'}${latestSurvey.materials.length > 0 ? ` · ${latestSurvey.materials.length} material(s)` : ''}`}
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
      width: pixel(104),
      align: 'end',
      renderCell: (wf) => (
        <Button
          size="sm"
          variant="secondary"
          label="View"
          onClick={() => setDrawerOrderCode(wf.order.code)}
        />
      ),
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
              isDisabled={loading}
              onClick={() => setRefreshTrigger((prev) => prev + 1)}
            />
          </HStack>
        </HStack>
      </Card>

      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <SegmentedControl
          label="Tech Lead operations view"
          value={isReviewQueueSection ? 'surveys' : section}
          onChange={(val) => {
            if (val === 'lifecycle') navigate(RoutePath.TECH_LEAD_LIFECYCLE);
            else if (val === 'plan-changes') navigate(RoutePath.TECH_LEAD_PLAN_CHANGES);
            else navigate(RoutePath.TECH_LEAD_SURVEYS);
          }}
        >
          <SegmentedControlItem value="surveys" label="Review Queue" />
          <SegmentedControlItem value="lifecycle" label="Connections" />
          <SegmentedControlItem value="plan-changes" label="Plan Changes" />
        </SegmentedControl>
      </HStack>

      <ApiErrorBanner title="Queue error" error={error} onDismiss={() => setError(null)} />

      {isReviewQueueSection && (
        <Card padding={6}>
          <VStack gap={5}>
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
              <SegmentedControl
                label="Filter review queue"
                value={reviewFilter}
                onChange={(val) => {
                  const next = val as ReviewStageFilter;
                  setReviewFilter(next);
                  if (section === 'activations' && next !== 'activation') {
                    navigate(RoutePath.TECH_LEAD_SURVEYS);
                  }
                }}
              >
                <SegmentedControlItem
                  value="ALL"
                  label={
                    combinedQueueRows.length > 0 ? `All (${combinedQueueRows.length})` : 'All'
                  }
                />
                <SegmentedControlItem
                  value="survey"
                  label={
                    surveyQueue.length > 0 ? `Surveys (${surveyQueue.length})` : 'Surveys'
                  }
                />
                <SegmentedControlItem
                  value="activation"
                  label={
                    activationQueue.length > 0
                      ? `Activations (${activationQueue.length})`
                      : 'Activations'
                  }
                />
              </SegmentedControl>

              <TextInput
                type="search"
                label="Search Review Queue"
                isLabelHidden
                placeholder="Search order, customer, address..."
                startIcon={<Icon icon="search" />}
                hasClear
                width={280}
                value={reviewSearch}
                onChange={setReviewSearch}
              />
            </HStack>

            {loading && combinedQueueRows.length === 0 ? (
              <HStack gap={2} vAlign="center">
                <Spinner size="md" label="Loading..." />
                <Text type="supporting">Loading review queue...</Text>
              </HStack>
            ) : (
              <>
                <Table<WorkflowQueueRow>
                  aria-label="Tech Lead Review Queue"
                  idKey="code"
                  density="compact"
                  dividers="rows"
                  hasHover
                  columns={queueColumns}
                  data={queuePagination.paginatedItems}
                  rowIndexStart={queuePagination.rowIndexStart}
                  rowCount={queuePagination.totalItems}
                  emptyState={
                    <EmptyState
                      title={
                        reviewFilter === 'survey'
                          ? 'No pending survey reviews'
                          : reviewFilter === 'activation'
                            ? 'No pending activations'
                            : 'No pending reviews'
                      }
                      description={
                        reviewSearch.trim()
                          ? 'No orders matched your search query.'
                          : 'Submitted survey and installation reports awaiting Tech Lead approval will appear here.'
                      }
                      icon={<Icon icon="info" />}
                      actions={
                        reviewSearch.trim() ? (
                          <Button
                            variant="secondary"
                            label="Clear Search"
                            onClick={() => setReviewSearch('')}
                          />
                        ) : undefined
                      }
                    />
                  }
                />
                <TablePaginationFooter
                  page={queuePagination.page}
                  pageSize={queuePagination.pageSize}
                  totalItems={queuePagination.totalItems}
                  onPageChange={queuePagination.setPage}
                  onPageSizeChange={queuePagination.setPageSize}
                  label="Tech Lead review queue pagination"
                />
              </>
            )}
          </VStack>
        </Card>
      )}

      {section === 'lifecycle' && (
        <TechnicalLifecycleSection
          roleMode="techlead"
          refreshTrigger={refreshTrigger}
          onCountChange={setSectionCount}
          onRefreshingChange={setLoading}
          hidePricing
        />
      )}
      {section === 'plan-changes' && (
        <PlanChangesSection
          roleMode="techlead"
          refreshTrigger={refreshTrigger}
          onCountChange={setSectionCount}
          onRefreshingChange={setLoading}
          hidePricing
        />
      )}

      {/* Step 5 Survey Review Dialog */}
      <Dialog
        isOpen={Boolean(reviewingSurveyOrder)}
        onOpenChange={(open) => {
          if (!open && !submittingSurvey) setReviewingSurveyOrder(null);
        }}
        purpose="form"
        width={700}
      >
        <Layout
          header={
            <DialogHeader
              title="Field Survey Report"
              subtitle={
                reviewingSurveyOrder && latestReviewSurvey
                  ? `${reviewingSurveyOrder.order.code} · Version #${latestReviewSurvey.version} · Surveyed by ${latestReviewSurvey.surveyedBy}`
                  : undefined
              }
              endContent={
                reviewingSurveyOrder && latestReviewSurvey ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Print"
                    onClick={() => handlePrintSurvey(reviewingSurveyOrder, latestReviewSurvey)}
                  />
                ) : undefined
              }
              hasDivider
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

                  <Card padding={4}>
                    <VStack gap={3}>
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                        <Text type="eyebrow">1. SUBSCRIBER & ORDER CONTEXT</Text>
                        <HStack gap={1.5} vAlign="center">
                          <ServiceTypeToken type={reviewingSurveyOrder.order.request.type} />
                          <Token
                            size="sm"
                            color="orange"
                            label={latestReviewSurvey.decision}
                          />
                        </HStack>
                      </HStack>
                      <MetadataList columns={2}>
                        <MetadataListItem label="Order Code">
                          <CopyableId
                            value={reviewingSurveyOrder.order.code}
                            label="Order Code"
                          />
                        </MetadataListItem>
                        <MetadataListItem label="Customer">
                          {reviewingSurveyOrder.order.request.customerPhone
                            ? `${reviewingSurveyOrder.order.request.customerName} (${reviewingSurveyOrder.order.request.customerPhone})`
                            : reviewingSurveyOrder.order.request.customerName}
                        </MetadataListItem>
                        <MetadataListItem label="Service Plan">
                          {`${reviewingSurveyOrder.order.request.planName} × ${reviewingSurveyOrder.order.request.connectionCount ?? 1} line(s)`}
                        </MetadataListItem>
                        <MetadataListItem label="Installation Address">
                          {`${reviewingSurveyOrder.order.request.address} (City ${reviewingSurveyOrder.order.request.cityCode})`}
                        </MetadataListItem>
                        <MetadataListItem label="Requested Equipment">
                          {reviewingSurveyOrder.requestedProductName || 'None selected'}
                        </MetadataListItem>
                        <MetadataListItem label="Surveyed At">
                          <Timestamp value={latestReviewSurvey.surveyedAt} format="date_time" />
                        </MetadataListItem>
                      </MetadataList>
                    </VStack>
                  </Card>

                  <Card padding={4}>
                    <VStack gap={3}>
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                        <Text type="eyebrow">2. TECHNICAL FEASIBILITY FINDINGS</Text>
                        <Token
                          size="sm"
                          color={latestReviewFeasible ? 'green' : 'red'}
                          label={latestReviewFeasible ? 'FEASIBLE' : 'NOT FEASIBLE'}
                        />
                      </HStack>
                      <MetadataList columns={2}>
                        <MetadataListItem label="Cable / Loop Distance">
                          {latestReviewSurvey.distanceMeters != null
                            ? `${latestReviewSurvey.distanceMeters} m`
                            : 'Not measured'}
                        </MetadataListItem>
                        <MetadataListItem label="Distance Check">
                          <Token
                            size="sm"
                            color={latestReviewSurvey.distanceOk ? 'green' : 'red'}
                            label={latestReviewSurvey.distanceOk ? 'PASS' : 'FAIL'}
                          />
                        </MetadataListItem>
                        <MetadataListItem label="Server / Distribution Port">
                          <Token
                            size="sm"
                            color={latestReviewSurvey.serverAvailable ? 'green' : 'red'}
                            label={latestReviewSurvey.serverAvailable ? 'AVAILABLE' : 'UNAVAILABLE'}
                          />
                        </MetadataListItem>
                        <MetadataListItem label="Landline Feasibility">
                          {latestReviewSurvey.landlineFeasible === null ? (
                            <Text type="supporting">Not required</Text>
                          ) : (
                            <Token
                              size="sm"
                              color={latestReviewSurvey.landlineFeasible ? 'green' : 'red'}
                              label={latestReviewSurvey.landlineFeasible ? 'PASS' : 'FAIL'}
                            />
                          )}
                        </MetadataListItem>
                        <MetadataListItem label="Recommended Equipment">
                          {latestReviewSurvey.recommendedProductName || 'No equipment required'}
                        </MetadataListItem>
                        <MetadataListItem label="Site Notes">
                          {latestReviewSurvey.siteNotes?.trim() || 'No site notes recorded'}
                        </MetadataListItem>
                      </MetadataList>
                    </VStack>
                  </Card>

                  <Card padding={4}>
                    <VStack gap={3}>
                      <Text type="eyebrow">3. MATERIALS & SITE EVIDENCE</Text>
                      {latestReviewSurvey.materials.length > 0 ? (
                        <VStack gap={2}>
                          {latestReviewSurvey.materials.map((m) => {
                            const sanitizedNote = stripPricingFromNote(m.note);
                            return (
                              <Card key={m.id} variant="muted" padding={3}>
                                <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                                  <VStack gap={0.5}>
                                    <Text weight="medium">{m.itemName}</Text>
                                    {sanitizedNote && (
                                      <Text type="supporting">{sanitizedNote}</Text>
                                    )}
                                  </VStack>
                                  <Token
                                    size="sm"
                                    color="gray"
                                    label={`${m.quantity} ${m.unit}`}
                                  />
                                </HStack>
                              </Card>
                            );
                          })}
                        </VStack>
                      ) : (
                        <Text type="supporting">No additional materials proposed.</Text>
                      )}

                      <Divider />

                      {latestReviewSurvey.attachmentDocumentId ? (
                        <WorkflowAttachmentPreview
                          documentId={latestReviewSurvey.attachmentDocumentId}
                          fileName={latestReviewSurvey.attachmentFileName}
                        />
                      ) : (
                        <Text type="supporting">No site photo or report attachment uploaded.</Text>
                      )}
                    </VStack>
                  </Card>

                  {!latestReviewFeasible && (
                    <Banner
                      status="warning"
                      container="card"
                      collapsible={false}
                      title="Technical feasibility check failed"
                      description="Cannot approve while Distance, Server, or required Dial-Up Landline check is FAIL. Return for re-survey or mark Not Feasible."
                    />
                  )}

                  <Divider />

                  <VStack gap={3}>
                    <Heading level={4}>Tech Lead Approval</Heading>
                    <FormLayout>
                      <Selector
                        label="Decision"
                        value={surveyDecision}
                        isDisabled={submittingSurvey}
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

                      <TextArea
                        label={surveyDecision === 'Approved' ? 'Review Note (optional)' : 'Reason / Instructions (required)'}
                        value={surveyReviewNote}
                        isDisabled={submittingSurvey}
                        onChange={setSurveyReviewNote}
                        isRequired={surveyDecision !== 'Approved'}
                      />
                    </FormLayout>
                  </VStack>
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
                  isDisabled={submittingSurvey}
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
        purpose="form"
        width={700}
      >
        <Layout
          header={
            <DialogHeader
              title="Installation & Handover Report"
              subtitle={(() => {
                if (!reviewingInstallOrder) return undefined;
                const latest =
                  reviewingInstallOrder.installationReports[
                    reviewingInstallOrder.installationReports.length - 1
                  ];
                return latest
                  ? `${reviewingInstallOrder.order.code} · Version #${latest.version} · Installed by ${latest.installedBy}`
                  : reviewingInstallOrder.order.code;
              })()}
              endContent={(() => {
                if (!reviewingInstallOrder) return undefined;
                const latest =
                  reviewingInstallOrder.installationReports[
                    reviewingInstallOrder.installationReports.length - 1
                  ];
                if (!latest) return undefined;
                return (
                  <Button
                    size="sm"
                    variant="secondary"
                    label="Print"
                    onClick={() => handlePrintInstallation(reviewingInstallOrder, latest)}
                  />
                );
              })()}
              hasDivider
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
                      <>
                        <Card padding={4}>
                          <VStack gap={3}>
                            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                              <Text type="eyebrow">1. SUBSCRIBER & ORDER CONTEXT</Text>
                              <HStack gap={1.5} vAlign="center">
                                <ServiceTypeToken type={reviewingInstallOrder.order.request.type} />
                                <Token size="sm" color="orange" label={latest.decision} />
                              </HStack>
                            </HStack>
                            <MetadataList columns={2}>
                              <MetadataListItem label="Order Code">
                                <CopyableId
                                  value={reviewingInstallOrder.order.code}
                                  label="Order Code"
                                />
                              </MetadataListItem>
                              <MetadataListItem label="Customer">
                                {reviewingInstallOrder.order.request.customerPhone
                                  ? `${reviewingInstallOrder.order.request.customerName} (${reviewingInstallOrder.order.request.customerPhone})`
                                  : reviewingInstallOrder.order.request.customerName}
                              </MetadataListItem>
                              <MetadataListItem label="Service Plan">
                                {`${reviewingInstallOrder.order.request.planName} × ${reviewingInstallOrder.order.request.connectionCount ?? 1} line(s)`}
                              </MetadataListItem>
                              <MetadataListItem label="Installation Address">
                                {`${reviewingInstallOrder.order.request.address} (City ${reviewingInstallOrder.order.request.cityCode})`}
                              </MetadataListItem>
                              <MetadataListItem label="Installed At">
                                <Timestamp value={latest.installedAt} format="date_time" />
                              </MetadataListItem>
                              <MetadataListItem label="Customer Representative">
                                {latest.customerRepresentative}
                              </MetadataListItem>
                            </MetadataList>
                          </VStack>
                        </Card>

                        <Card padding={4}>
                          <VStack gap={3}>
                            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                              <Text type="eyebrow">2. EQUIPMENT & ACCEPTANCE TEST</Text>
                              <Token
                                size="sm"
                                color={latest.signalTestPassed && latest.customerAccepted ? 'green' : 'red'}
                                label={
                                  latest.signalTestPassed && latest.customerAccepted
                                    ? 'HANDOVER PASSED'
                                    : 'CHECK FAILED'
                                }
                              />
                            </HStack>
                            <MetadataList columns={2}>
                              <MetadataListItem label="Assigned Equipment">
                                {`${latest.assignedProductName || 'None'} × ${latest.equipmentQuantity}`}
                              </MetadataListItem>
                              <MetadataListItem label="Serial Number">
                                {latest.serialNumber || '—'}
                              </MetadataListItem>
                              <MetadataListItem label="Port / Line Code">
                                {latest.portOrLineCode || '—'}
                              </MetadataListItem>
                              <MetadataListItem label="Measured Speed">
                                {latest.measuredSpeedKbps != null ? `${latest.measuredSpeedKbps} Kbps` : '—'}
                              </MetadataListItem>
                              <MetadataListItem label="Signal Test">
                                <Token
                                  size="sm"
                                  color={latest.signalTestPassed ? 'green' : 'red'}
                                  label={latest.signalTestPassed ? 'PASSED' : 'FAILED'}
                                />
                              </MetadataListItem>
                              <MetadataListItem label="Customer Acceptance">
                                <Token
                                  size="sm"
                                  color={latest.customerAccepted ? 'green' : 'red'}
                                  label={latest.customerAccepted ? 'ACCEPTED' : 'NOT ACCEPTED'}
                                />
                              </MetadataListItem>
                              <MetadataListItem label="Signal Notes">
                                {latest.signalNote?.trim() || '—'}
                              </MetadataListItem>
                              <MetadataListItem label="Handover Notes">
                                {latest.handoverNote?.trim() || '—'}
                              </MetadataListItem>
                            </MetadataList>
                          </VStack>
                        </Card>

                        <Card padding={4}>
                          <VStack gap={3}>
                            <Text type="eyebrow">3. MATERIALS DELIVERED & EVIDENCE</Text>
                            {latest.materials.length > 0 ? (
                              <VStack gap={2}>
                                {latest.materials.map((m) => {
                                  const sanitizedNote = stripPricingFromNote(m.note);
                                  return (
                                    <Card key={m.id} variant="muted" padding={3}>
                                      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                                        <VStack gap={0.5}>
                                          <Text weight="medium">{m.itemName}</Text>
                                          {sanitizedNote && (
                                            <Text type="supporting">{sanitizedNote}</Text>
                                          )}
                                        </VStack>
                                        <Token
                                          size="sm"
                                          color="gray"
                                          label={`${m.quantity} ${m.unit}`}
                                        />
                                      </HStack>
                                    </Card>
                                  );
                                })}
                              </VStack>
                            ) : (
                              <Text type="supporting">No extra materials delivered.</Text>
                            )}

                            <Divider />

                            {latest.attachmentDocumentId ? (
                              <WorkflowAttachmentPreview
                                documentId={latest.attachmentDocumentId}
                                fileName={latest.attachmentFileName}
                              />
                            ) : (
                              <Text type="supporting">No handover photo or attachment uploaded.</Text>
                            )}
                          </VStack>
                        </Card>
                      </>
                    );
                  })()}

                  <Divider />

                  <VStack gap={3}>
                    <Heading level={4}>Tech Lead Activation Decision</Heading>
                    <FormLayout>
                      <Selector
                        label="Decision"
                        value={installDecision}
                        isDisabled={submittingInstall}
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
                        isDisabled={submittingInstall}
                        onChange={setInstallReviewNote}
                        isRequired={installDecision !== 'Approved'}
                      />
                    </FormLayout>
                  </VStack>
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
                  isDisabled={submittingInstall}
                  onClick={() => void handleSubmitInstallReview()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <OrderWorkflowDrawer
        orderCode={drawerOrderCode}
        hidePricing
        onClose={() => setDrawerOrderCode(null)}
        renderFooterActions={(wf) => {
          const latestSurvey = wf.surveyReports[wf.surveyReports.length - 1];
          const latestInstall = wf.installationReports[wf.installationReports.length - 1];
          if (wf.order.status === 'SurveySubmitted' && latestSurvey) {
            return (
              <Button
                variant="primary"
                label="Review Survey"
                onClick={() => {
                  setDrawerOrderCode(null);
                  openSurveyModal(wf);
                }}
              />
            );
          }
          if (wf.order.status === 'InstallationSubmitted' && latestInstall) {
            return (
              <Button
                variant="primary"
                label="Review Install"
                onClick={() => {
                  setDrawerOrderCode(null);
                  openInstallModal(wf);
                }}
              />
            );
          }
          return null;
        }}
      />
    </VStack>
  );
}
