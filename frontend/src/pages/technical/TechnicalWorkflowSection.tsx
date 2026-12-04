import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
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
import {
  getWorkflowOrders,
  submitInstallationReport,
  submitSiteSurvey,
} from '../../services/workflowApi';
import {
  ApiError,
  CABLE_DISTANCE_TIERS,
  type CableDistanceTier,
  type OrderWorkflowView,
} from '../../types/nexus';

type WorkflowRow = OrderWorkflowView & Record<string, unknown>;

export function TechnicalWorkflowSection({
  mode,
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: {
  mode: 'surveys' | 'installations' | 'reports';
  refreshTrigger: number;
  onCountChange?: (count: number | null) => void;
  onRefreshingChange?: (refreshing: boolean) => void;
}): JSX.Element {
  const toast = useToast();
  const [orders, setOrders] = useState<OrderWorkflowView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [reportFilter, setReportFilter] = useState<'ALL' | 'SURVEYED' | 'INSTALLED'>('ALL');

  // Survey Dialog State
  const [surveyTarget, setSurveyTarget] = useState<OrderWorkflowView | null>(null);
  const [distanceOk, setDistanceOk] = useState(true);
  const [serverAvailable, setServerAvailable] = useState(true);
  const [landlineFeasible, setLandlineFeasible] = useState(true);
  const [isSiteSuitable, setIsSiteSuitable] = useState(true);
  const [needsExtraCable, setNeedsExtraCable] = useState(false);
  const [cableTier, setCableTier] = useState<CableDistanceTier>('NONE');
  const [estimatedMeters, setEstimatedMeters] = useState('0');
  const [surveyNotes, setSurveyNotes] = useState('');
  const [surveyFile, setSurveyFile] = useState<File | null>(null);
  const [submittingSurvey, setSubmittingSurvey] = useState(false);
  const [surveyError, setSurveyError] = useState<string | null>(null);

  // Installation Dialog State
  const [installTarget, setInstallTarget] = useState<OrderWorkflowView | null>(null);
  const [actualMeters, setActualMeters] = useState('0');
  const [signalTest, setSignalTest] = useState('Optical RX -18 dBm · Ping 4ms PASS');
  const [handoverName, setHandoverName] = useState('');
  const [installNotes, setInstallNotes] = useState('');
  const [installFile, setInstallFile] = useState<File | null>(null);
  const [submittingInstall, setSubmittingInstall] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  const [reportCode, setReportCode] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    onRefreshingChange?.(true);
    setError(null);
    try {
      const statusParam =
        mode === 'surveys' ? 'Pending' : mode === 'installations' ? 'ApprovedForInstall' : undefined;
      const data = await getWorkflowOrders({ status: statusParam, q: search.trim() || undefined });
      setOrders(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load workflow orders.');
    } finally {
      setLoading(false);
      onRefreshingChange?.(false);
    }
  }, [mode, search, onRefreshingChange]);

  useEffect(() => {
    void Promise.resolve().then(() => loadOrders());
  }, [loadOrders, refreshTrigger]);

  const filteredOrders = useMemo(() => {
    if (mode !== 'reports') return orders;
    if (reportFilter === 'SURVEYED') return orders.filter((o) => o.survey !== null);
    if (reportFilter === 'INSTALLED') return orders.filter((o) => o.installation !== null);
    return orders.filter((o) => o.survey !== null || o.installation !== null);
  }, [mode, orders, reportFilter]);

  useEffect(() => {
    onCountChange?.(filteredOrders.length);
  }, [filteredOrders.length, onCountChange]);

  const openSurveyModal = (order: OrderWorkflowView) => {
    setSurveyTarget(order);
    setDistanceOk(true);
    setServerAvailable(true);
    setLandlineFeasible(true);
    setIsSiteSuitable(true);
    setNeedsExtraCable(false);
    setCableTier('NONE');
    setEstimatedMeters('0');
    setSurveyNotes('');
    setSurveyFile(null);
    setSurveyError(null);
  };

  const openInstallModal = (order: OrderWorkflowView) => {
    setInstallTarget(order);
    setActualMeters(String(order.survey?.estimatedCableMeters ?? 0));
    setSignalTest('Line & Optical Signal PASS');
    setHandoverName(order.customerName);
    setInstallNotes('');
    setInstallFile(null);
    setInstallError(null);
  };

  async function handleSubmitSurvey() {
    if (!surveyTarget) return;
    if (!surveyFile) {
      setSurveyError('Upload a photo of the installation site as survey evidence.');
      return;
    }
    if (!surveyNotes.trim()) {
      setSurveyError('Enter site survey observations and notes.');
      return;
    }
    const tierToSend = needsExtraCable ? cableTier : 'NONE';
    const metersInt = needsExtraCable ? Number(estimatedMeters || '0') : 0;
    if (needsExtraCable && (tierToSend === 'NONE' || !Number.isInteger(metersInt) || metersInt <= 0)) {
      setSurveyError('Select a cable distance tier and enter positive estimated meters.');
      return;
    }

    const fd = new FormData();
    fd.append('evidence', surveyFile);
    fd.append('distanceOk', String(distanceOk));
    fd.append('serverAvailable', String(serverAvailable));
    if (surveyTarget.serviceType === 'D' && !surveyTarget.hasNexusLandline) {
      fd.append('landlineFeasible', String(landlineFeasible));
    }
    fd.append('isSiteSuitable', String(isSiteSuitable));
    fd.append('needsExtraCable', String(needsExtraCable));
    fd.append('cableDistanceTier', tierToSend);
    fd.append('estimatedCableMeters', String(metersInt));
    fd.append('surveyNotes', surveyNotes.trim());

    setSubmittingSurvey(true);
    setSurveyError(null);
    try {
      await submitSiteSurvey(surveyTarget.code, fd);
      toast({
        body: `Site survey submitted for ${surveyTarget.code} and sent to Tech-Lead for confirmation.`,
      });
      setSurveyTarget(null);
      await loadOrders();
    } catch (err) {
      setSurveyError(err instanceof ApiError ? err.message : 'Unable to submit site survey.');
    } finally {
      setSubmittingSurvey(false);
    }
  }

  async function handleSubmitInstallation() {
    if (!installTarget) return;
    const metersInt = Number(actualMeters || '0');
    if (!Number.isInteger(metersInt) || metersInt < 0) {
      setInstallError('Actual cable meters must be 0 or greater.');
      return;
    }
    if (!signalTest.trim()) {
      setInstallError('Enter signal / line test verification result.');
      return;
    }
    if (!handoverName.trim()) {
      setInstallError('Enter the customer handover recipient name.');
      return;
    }

    const fd = new FormData();
    fd.append('actualCableMeters', String(metersInt));
    fd.append('signalTestResult', signalTest.trim());
    fd.append('customerHandoverName', handoverName.trim());
    fd.append('installationNotes', installNotes.trim());
    if (installFile) {
      fd.append('evidence', installFile);
    }

    setSubmittingInstall(true);
    setInstallError(null);
    try {
      await submitInstallationReport(installTarget.code, fd);
      toast({
        body: `Installation report recorded for ${installTarget.code}. Ready for Tech-Lead network activation.`,
      });
      setInstallTarget(null);
      await loadOrders();
    } catch (err) {
      setInstallError(err instanceof ApiError ? err.message : 'Unable to submit installation report.');
    } finally {
      setSubmittingInstall(false);
    }
  }

  const rows = filteredOrders as WorkflowRow[];
  const pagination = useClientPagination(rows, { resetKey: `${mode}|${reportFilter}|${search}` });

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
      width: proportional(1.5),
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
      header: 'Plan',
      width: proportional(1.2),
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
      key: 'workflowState',
      header: mode === 'installations' ? 'Hardware & Surcharge' : 'Payment / Status',
      width: proportional(1.5),
      renderCell: (row) => {
        if (mode === 'surveys') {
          return row.upfrontPaid ? (
            <Token size="sm" color="green" label={`Upfront Paid (${formatUsd(row.upfrontTotalAmount)})`} />
          ) : (
            <Token size="sm" color="red" label={`Awaiting Retail (${formatUsd(row.upfrontTotalAmount)})`} />
          );
        }
        if (mode === 'installations') {
          return (
            <VStack gap={0.5}>
              <Text weight="semibold">
                {row.survey?.allocatedProductName
                  ? `${row.survey.allocatedProductName}${row.survey.allocatedSerialNumber ? ` (${row.survey.allocatedSerialNumber})` : ''}`
                  : 'No hardware allocated'}
              </Text>
              <Text type="supporting">
                Surcharge: {formatUsd(row.surchargeTotalAmount)}{' '}
                {row.surchargeTotalAmount > 0 ? (row.surchargePaid ? '· Paid' : '· Unpaid at Billing') : '· None'}
              </Text>
            </VStack>
          );
        }
        return (
          <VStack gap={1}>
            <OrderStatusPill status={row.status} />
            <HStack gap={1} wrap="wrap">
              {row.survey && <Token size="sm" color="blue" label={row.survey.reportCode} />}
              {row.installation && <Token size="sm" color="green" label={row.installation.reportCode} />}
            </HStack>
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(110),
      align: 'end',
      renderCell: (row) => (
        <HStack gap={1.5} hAlign="end" wrap="nowrap">
          {mode === 'surveys' && (
            <ActionIconButton
              action="survey"
              variant="primary"
              label="Submit Site Survey"
              isDisabled={!row.upfrontPaid}
              tooltip={
                !row.upfrontPaid
                  ? 'Retail must collect upfront payment (Deposit + Rental + Tax) before site survey.'
                  : 'Submit Site Survey'
              }
              onClick={() => openSurveyModal(row)}
            />
          )}
          {mode === 'installations' && (
            <>
              <ActionIconButton
                action="reports"
                variant="secondary"
                label="View Survey Report"
                onClick={() => setReportCode(row.code)}
              />
              <ActionIconButton
                action="install"
                variant="primary"
                label="Complete Installation"
                onClick={() => openInstallModal(row)}
              />
            </>
          )}
          {mode === 'reports' && (
            <ActionIconButton
              action="reports"
              variant="primary"
              label="View & Print Reports"
              onClick={() => setReportCode(row.code)}
            />
          )}
        </HStack>
      ),
    },
  ];

  const selectedTierObj = CABLE_DISTANCE_TIERS.find((t) => t.value === cableTier);

  return (
    <Card padding={6}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
          <HStack gap={3} vAlign="center" wrap="wrap">
            {mode === 'reports' && (
              <SegmentedControl
                label="Report filter"
                value={reportFilter}
                onChange={(val) => setReportFilter(val as 'ALL' | 'SURVEYED' | 'INSTALLED')}
              >
                <SegmentedControlItem value="ALL" label="All Reports" />
                <SegmentedControlItem value="SURVEYED" label="Site Surveys" />
                <SegmentedControlItem value="INSTALLED" label="Installations" />
              </SegmentedControl>
            )}
            <Badge variant="neutral" label={`${filteredOrders.length} orders`} />
          </HStack>

          <TextInput
            type="search"
            label="Search Orders"
            placeholder="Order ID, customer name, or phone..."
            startIcon={<Icon icon="search" />}
            hasClear
            width={320}
            value={search}
            onChange={setSearch}
          />
        </HStack>

        <ApiErrorBanner title="Workflow error" error={error} onDismiss={() => setError(null)} />

        {loading && orders.length === 0 ? (
          <Center padding={6}>
            <Spinner size="lg" label="Loading technical workflow..." />
          </Center>
        ) : (
          <>
            <Table<WorkflowRow>
              aria-label="Technical Workflow Table"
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
                    mode === 'surveys'
                      ? 'No orders awaiting site survey'
                      : mode === 'installations'
                        ? 'No approved installations pending'
                        : 'No survey or installation reports recorded'
                  }
                  description={
                    mode === 'surveys'
                      ? 'New Pending orders confirmed by Retail will appear here.'
                      : mode === 'installations'
                        ? 'Orders approved by Tech-Lead with issued hardware appear here for physical installation.'
                        : 'Completed Site Survey and Installation reports appear here for viewing and printing.'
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
              label="Technical workflow pagination"
            />
          </>
        )}
      </VStack>

      {/* Site Survey Evidence Submission Dialog */}
      <Dialog
        isOpen={!!surveyTarget}
        onOpenChange={(open) => {
          if (!open && !submittingSurvey) setSurveyTarget(null);
        }}
        purpose="form"
        width={560}
      >
        <Layout
          header={
            <DialogHeader
              title={surveyTarget ? `Site Survey · ${surveyTarget.code}` : 'Site Survey'}
              subtitle="Record site suitability, extra cable tier, and upload on-site photo evidence for Tech-Lead review."
              onOpenChange={(open) => {
                if (!open && !submittingSurvey) setSurveyTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {surveyTarget && (
                <VStack gap={3}>
                  <ApiErrorBanner title="Survey failed" error={surveyError} onDismiss={() => setSurveyError(null)} />
                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer">{surveyTarget.customerName}</MetadataListItem>
                    <MetadataListItem label="Address">{surveyTarget.address}</MetadataListItem>
                  </MetadataList>
                  <FormLayout>
                    <CheckboxInput
                      label="Loop distance within optical/copper limits"
                      value={distanceOk}
                      onChange={setDistanceOk}
                    />
                    <CheckboxInput
                      label="Distribution port available on local server"
                      value={serverAvailable}
                      onChange={setServerAvailable}
                    />
                    {surveyTarget.serviceType === 'D' && !surveyTarget.hasNexusLandline && (
                      <CheckboxInput
                        label="Landline pair feasible for Dial-Up"
                        value={landlineFeasible}
                        onChange={setLandlineFeasible}
                      />
                    )}
                    <CheckboxInput
                      label="Site is physically suitable for installation"
                      value={isSiteSuitable}
                      onChange={setIsSiteSuitable}
                    />
                    <CheckboxInput
                      label="Requires pulling extra drop cable"
                      value={needsExtraCable}
                      onChange={(checked) => {
                        setNeedsExtraCable(checked);
                        if (!checked) {
                          setCableTier('NONE');
                          setEstimatedMeters('0');
                        } else if (cableTier === 'NONE') {
                          setCableTier('UP_TO_50M');
                          setEstimatedMeters('35');
                        }
                      }}
                    />

                    {needsExtraCable && (
                      <>
                        <Selector
                          label="Cable Distance Tier (Fixed Rate)"
                          value={cableTier}
                          onChange={(val) => setCableTier(val as CableDistanceTier)}
                          options={CABLE_DISTANCE_TIERS.filter((t) => t.value !== 'NONE').map((t) => ({
                            value: t.value,
                            label: t.label,
                          }))}
                        />
                        <TextInput
                          label="Estimated Extra Cable (meters)"
                          value={estimatedMeters}
                          onChange={setEstimatedMeters}
                          inputMode="numeric"
                          description={
                            selectedTierObj
                              ? `Proposed cable fee: ${formatUsd(selectedTierObj.fee)} (before 12.24% tax; Tech-Lead confirms final quote).`
                              : undefined
                          }
                        />
                      </>
                    )}

                    <VStack gap={1}>
                      <Text weight="medium">Site Evidence Photo (PNG / JPG / WEBP, required)</Text>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                          setSurveyFile(e.target.files?.[0] ?? null)
                        }
                      />
                      {surveyFile && (
                        <Text type="supporting">
                          Selected: {surveyFile.name} ({Math.round(surveyFile.size / 1024)} KB)
                        </Text>
                      )}
                    </VStack>

                    <TextArea
                      label="Site Survey Notes (Biên bản khảo sát)"
                      value={surveyNotes}
                      onChange={setSurveyNotes}
                      placeholder="Describe pole/conduit path, signal conditions, obstacles, or why unsuitable..."
                      isRequired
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
                  onClick={() => setSurveyTarget(null)}
                />
                <Button
                  variant="primary"
                  label="Submit Survey to Tech-Lead"
                  isLoading={submittingSurvey}
                  onClick={() => void handleSubmitSurvey()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {/* Complete Installation Dialog */}
      <Dialog
        isOpen={!!installTarget}
        onOpenChange={(open) => {
          if (!open && !submittingInstall) setInstallTarget(null);
        }}
        purpose="form"
        width={540}
      >
        <Layout
          header={
            <DialogHeader
              title={installTarget ? `Installation Handover · ${installTarget.code}` : 'Complete Installation'}
              subtitle="Record actual cable used, signal test, and customer handover to generate Biên bản lắp đặt."
              onOpenChange={(open) => {
                if (!open && !submittingInstall) setInstallTarget(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {installTarget && (
                <VStack gap={3}>
                  <ApiErrorBanner
                    title="Installation error"
                    error={installError}
                    onDismiss={() => setInstallError(null)}
                  />
                  {installTarget.surchargeTotalAmount > 0 && !installTarget.surchargePaid && (
                    <Banner
                      status="warning"
                      container="section"
                      collapsible={false}
                      title="Post-survey surcharge pending at Billing"
                      description={`You may complete physical installation now, and Tech-Lead will activate the network once Billing collects ${formatUsd(installTarget.surchargeTotalAmount)}.`}
                    />
                  )}
                  <MetadataList columns={2}>
                    <MetadataListItem label="Allocated Hardware">
                      {installTarget.survey?.allocatedProductName || 'None'}
                    </MetadataListItem>
                    <MetadataListItem label="Serial Number">
                      {installTarget.survey?.allocatedSerialNumber || '—'}
                    </MetadataListItem>
                  </MetadataList>
                  <FormLayout>
                    <TextInput
                      label="Actual Cable Pulled (meters)"
                      value={actualMeters}
                      onChange={setActualMeters}
                      inputMode="numeric"
                      isRequired
                    />
                    <TextInput
                      label="Signal / Line Test Result"
                      value={signalTest}
                      onChange={setSignalTest}
                      placeholder="e.g. Optical RX -18.2 dBm · Speedtest 100Mbps PASS"
                      isRequired
                    />
                    <TextInput
                      label="Customer Handover Recipient"
                      value={handoverName}
                      onChange={setHandoverName}
                      isRequired
                    />
                    <VStack gap={1}>
                      <Text weight="medium">Completed Installation Photo (optional)</Text>
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                          setInstallFile(e.target.files?.[0] ?? null)
                        }
                      />
                    </VStack>
                    <TextArea
                      label="Installation Notes (Biên bản lắp đặt)"
                      value={installNotes}
                      onChange={setInstallNotes}
                      placeholder="Port details, router placement, customer sign-off remarks..."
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
                  onClick={() => setInstallTarget(null)}
                />
                <Button
                  variant="primary"
                  label="Submit Installation Report"
                  isLoading={submittingInstall}
                  onClick={() => void handleSubmitInstallation()}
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
    </Card>
  );
}
