/**
 * Unified Technical field work queue combining pending Field Surveys (SurveyPending) and
 * Installations (ReadyForInstallation) into a single filterable table, with contextual
 * Submit Survey / Submit Install actions inside the View Drawer.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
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
import {
  ApiErrorBanner,
  CopyableId,
  OrderStatusPill,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getTechnicalSurveyRoute } from '../../router/router';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import {
  getTechnicalWorkflowQueue,
  submitInstallationReport,
} from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

type QueueStageFilter = 'ALL' | 'survey' | 'installation';

type WorkQueueRow = OrderWorkflowView &
  Record<string, unknown> & {
    code: string;
    taskKind: 'survey' | 'installation';
  };

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function TechnicalWorkQueueSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
  initialFilter = 'ALL',
  onStageFilterChange,
}: TechnicalSectionProps & {
  initialFilter?: QueueStageFilter;
  onStageFilterChange?: (next: QueueStageFilter) => void;
}): JSX.Element {
  const toast = useToast();
  const [stageFilter, setStageFilter] = useState<QueueStageFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [surveyQueue, setSurveyQueue] = useState<OrderWorkflowView[]>([]);
  const [installQueue, setInstallQueue] = useState<OrderWorkflowView[]>([]);
  const [products, setProducts] = useState<EquipmentStockView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);

  // Installation Report Dialog state
  const [activeOrder, setActiveOrder] = useState<OrderWorkflowView | null>(null);
  const [assignedProductId, setAssignedProductId] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState('');
  const [equipmentQuantity, setEquipmentQuantity] = useState('1');
  const [portOrLineCode, setPortOrLineCode] = useState('');
  const [signalTestPassed, setSignalTestPassed] = useState(true);
  const [measuredSpeedKbps, setMeasuredSpeedKbps] = useState('');
  const [customerRep, setCustomerRep] = useState('');
  const [customerAccepted, setCustomerAccepted] = useState(true);
  const [handoverNote, setHandoverNote] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const submittingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const [prevInitialFilter, setPrevInitialFilter] = useState<QueueStageFilter>(initialFilter);
  if (prevInitialFilter !== initialFilter) {
    setPrevInitialFilter(initialFilter);
    if (initialFilter === 'installation') {
      setStageFilter('installation');
    }
  }

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    onRefreshingChange(true);
    setError(null);
    try {
      const [surveys, installs, equipData] = await Promise.all([
        getTechnicalWorkflowQueue('survey'),
        getTechnicalWorkflowQueue('installation'),
        getTechnicalEquipment().catch(() => [] as EquipmentStockView[]),
      ]);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setSurveyQueue(surveys);
      setInstallQueue(installs);
      setProducts(equipData.filter((p) => p.active));
      onCountChange(surveys.length + installs.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load field work queue.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        onRefreshingChange(false);
      }
    }
  }, [onCountChange, onRefreshingChange]);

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

  const combinedRows = useMemo<WorkQueueRow[]>(() => {
    const rows: WorkQueueRow[] = [];
    const seen = new Set<string>();
    for (const wf of surveyQueue) {
      if (seen.has(wf.order.code)) continue;
      seen.add(wf.order.code);
      rows.push({ ...wf, code: wf.order.code, taskKind: 'survey' });
    }
    for (const wf of installQueue) {
      if (seen.has(wf.order.code)) continue;
      seen.add(wf.order.code);
      rows.push({ ...wf, code: wf.order.code, taskKind: 'installation' });
    }
    return rows;
  }, [surveyQueue, installQueue]);

  const filteredRows = useMemo<WorkQueueRow[]>(() => {
    const needle = searchQuery.trim().toLowerCase();
    return combinedRows.filter((row) => {
      if (stageFilter !== 'ALL' && row.taskKind !== stageFilter) {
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
  }, [combinedRows, stageFilter, searchQuery]);

  const pagination = useClientPagination(filteredRows, {
    defaultPageSize: 10,
    resetKey: `${stageFilter}::${searchQuery.trim().toLowerCase()}`,
  });

  const openInstallModal = (wf: OrderWorkflowView) => {
    const approvedSurvey = wf.surveyReports.filter((r) => r.decision === 'Approved').slice(-1)[0];
    const lastInstall = wf.installationReports[wf.installationReports.length - 1];
    const isRework = lastInstall?.decision === 'RejectedForRework';
    const isLockedEquipment = wf.requestedProductId != null;
    const defaultProduct = isLockedEquipment
      ? wf.requestedProductId
      : isRework && lastInstall?.assignedProductId != null
        ? lastInstall.assignedProductId
        : approvedSurvey
          ? approvedSurvey.recommendedProductId
          : null;
    setActiveOrder(wf);
    setAssignedProductId(defaultProduct ? String(defaultProduct) : '');
    setSerialNumber(isRework ? (lastInstall.serialNumber ?? '') : '');
    setEquipmentQuantity(
      isLockedEquipment
        ? String(Math.max(1, wf.order.request.connectionCount ?? 1))
        : isRework && lastInstall.equipmentQuantity >= 1
          ? String(lastInstall.equipmentQuantity)
          : String(wf.order.request.connectionCount ?? 1),
    );
    setPortOrLineCode(isRework ? (lastInstall.portOrLineCode ?? '') : '');
    setSignalTestPassed(isRework ? lastInstall.signalTestPassed : true);
    setMeasuredSpeedKbps(
      isRework && lastInstall.measuredSpeedKbps != null
        ? String(lastInstall.measuredSpeedKbps)
        : '',
    );
    setCustomerRep(
      isRework && lastInstall.customerRepresentative?.trim()
        ? lastInstall.customerRepresentative
        : wf.order.request.customerName,
    );
    setCustomerAccepted(isRework ? lastInstall.customerAccepted : true);
    setHandoverNote(isRework ? (lastInstall.handoverNote ?? '') : '');
    setAttachmentFile(null);
    setAttachmentError(null);
    setSubmitError(null);
  };

  const handleSubmitInstall = async () => {
    if (!activeOrder || submittingRef.current || submitting) return;

    const repName = customerRep.trim();
    if (!repName) {
      setSubmitError('Customer Representative Name is required.');
      return;
    }

    const isLockedEquipment = activeOrder.requestedProductId != null;
    const lockedOrderQty = Math.max(1, activeOrder.order.request.connectionCount ?? 1);
    const parsedEqQty = isLockedEquipment ? lockedOrderQty : Number(equipmentQuantity.trim());
    if (
      !isLockedEquipment &&
      (!equipmentQuantity.trim() || !Number.isInteger(parsedEqQty) || parsedEqQty < 1)
    ) {
      setSubmitError('Equipment Quantity must be a positive whole number.');
      return;
    }

    let parsedSpeed: number | null = null;
    if (measuredSpeedKbps.trim()) {
      const speed = Number(measuredSpeedKbps.trim());
      if (!Number.isInteger(speed) || speed < 1) {
        setSubmitError('Measured Speed (Kbps) must be a positive whole number.');
        return;
      }
      parsedSpeed = speed;
    }

    const approvedSurvey = activeOrder.surveyReports
      .filter((r) => r.decision === 'Approved')
      .slice(-1)[0];
    const deliveredMaterials = (approvedSurvey?.materials ?? [])
      .filter((m) => m.approvedQuantity > 0)
      .map((m) => ({
        itemName: m.itemName,
        unit: m.unit,
        quantity: m.approvedQuantity,
        note: m.note ?? null,
      }));

    if (!attachmentFile) {
      const msg =
        'Please upload an installation handover photo or signed PDF report before submitting.';
      setAttachmentError(msg);
      setSubmitError(msg);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setAttachmentError(null);
    setSubmitError(null);
    try {
      const lockedAssignedProductId =
        activeOrder.requestedProductId != null
          ? activeOrder.requestedProductId
          : assignedProductId
            ? Number(assignedProductId)
            : null;

      await submitInstallationReport(
        activeOrder.order.code,
        {
          assignedProductId: lockedAssignedProductId,
          serialNumber: serialNumber.trim() || null,
          equipmentQuantity: parsedEqQty,
          portOrLineCode: portOrLineCode.trim() || null,
          signalTestPassed,
          measuredSpeedKbps: parsedSpeed,
          signalNote: '',
          customerRepresentative: repName,
          customerAccepted,
          handoverNote: handoverNote.trim(),
          materials: deliveredMaterials,
        },
        attachmentFile,
      );
      if (!isMountedRef.current) return;
      toast({
        body: `Submitted Installation Report for ${activeOrder.order.code}. Sent to Tech Lead for activation.`,
      });
      setActiveOrder(null);
      await load();
    } catch (err) {
      if (!isMountedRef.current) return;
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit installation report.');
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const columns: TableColumn<WorkQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(220),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        const lastInstall = wf.installationReports[wf.installationReports.length - 1];
        return (
          <VStack gap={1} hAlign="start">
            <CopyableId value={wf.order.code} label="Order Code" />
            <HStack gap={1.5} vAlign="center" wrap="wrap">
              <ServiceTypeToken type={wf.order.request.type} />
              <OrderStatusPill status={wf.order.status} />
              {wf.taskKind === 'survey' && lastSurvey?.decision === 'RejectedForResurvey' && (
                <Token size="sm" color="red" label="Re-Survey" />
              )}
              {wf.taskKind === 'installation' && lastInstall?.decision === 'RejectedForRework' && (
                <Token size="sm" color="red" label="Rework" />
              )}
            </HStack>
          </VStack>
        );
      },
    },
    {
      key: 'task',
      header: 'Task',
      width: pixel(120),
      renderCell: (wf) => (
        <Token
          size="sm"
          color={wf.taskKind === 'survey' ? 'blue' : 'purple'}
          label={wf.taskKind === 'survey' ? 'Field Survey' : 'Installation'}
        />
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Address',
      width: proportional(1.4, { minWidth: 190 }),
      renderCell: (wf) => (
        <VStack gap={0.5}>
          <Text weight="medium">{wf.order.request.customerName}</Text>
          <Text type="supporting">
            {`${wf.order.request.address} (City ${wf.order.request.cityCode})`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'plan',
      header: 'Plan & Equipment',
      width: proportional(1.5, { minWidth: 200 }),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        const lastInstall = wf.installationReports[wf.installationReports.length - 1];
        const approvedSurvey = wf.surveyReports
          .filter((r) => r.decision === 'Approved')
          .slice(-1)[0];
        const equipmentLabel =
          wf.taskKind === 'installation'
            ? approvedSurvey?.recommendedProductName || wf.requestedProductName || 'None'
            : wf.requestedProductName || 'None';
        const techLeadNote =
          wf.taskKind === 'survey' ? lastSurvey?.reviewNote : lastInstall?.reviewNote;
        return (
          <VStack gap={0.5}>
            <Text hasTabularNumbers>
              {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1}`}
            </Text>
            <Text type="supporting">
              {wf.taskKind === 'survey'
                ? `Equipment: ${equipmentLabel} · Deposit verified`
                : `Equipment: ${equipmentLabel} · Post-survey settled`}
            </Text>
            {techLeadNote && (
              <Text type="supporting">{`Tech Lead note: ${techLeadNote}`}</Text>
            )}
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
          onClick={() => setDrawerCode(wf.order.code)}
        />
      ),
    },
  ];

  return (
    <Card padding={6}>
      <VStack gap={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Filter work queue by stage"
            value={stageFilter}
            onChange={(val) => {
              const next = val as QueueStageFilter;
              setStageFilter(next);
              onStageFilterChange?.(next);
            }}
          >
            <SegmentedControlItem
              value="ALL"
              label={combinedRows.length > 0 ? `All (${combinedRows.length})` : 'All'}
            />
            <SegmentedControlItem
              value="survey"
              label={surveyQueue.length > 0 ? `Surveys (${surveyQueue.length})` : 'Surveys'}
            />
            <SegmentedControlItem
              value="installation"
              label={
                installQueue.length > 0
                  ? `Installations (${installQueue.length})`
                  : 'Installations'
              }
            />
          </SegmentedControl>

          <TextInput
            type="search"
            label="Search Work Queue"
            isLabelHidden
            placeholder="Search order, customer, address..."
            startIcon={<Icon icon="search" />}
            hasClear
            width={280}
            value={searchQuery}
            onChange={setSearchQuery}
          />
        </HStack>

        <ApiErrorBanner title="Work queue error" error={error} onDismiss={() => setError(null)} />

        {loading && combinedRows.length === 0 ? (
          <HStack gap={2} vAlign="center">
            <Spinner size="md" label="Loading..." />
            <Text type="supporting">Loading field work queue...</Text>
          </HStack>
        ) : (
          <>
            <Table<WorkQueueRow>
              aria-label="Technical Field Work Queue"
              idKey="code"
              density="compact"
              dividers="rows"
              hasHover
              columns={columns}
              data={pagination.paginatedItems}
              rowIndexStart={pagination.rowIndexStart}
              rowCount={pagination.totalItems}
              emptyState={
                <EmptyState
                  title={
                    stageFilter === 'survey'
                      ? 'No pending field surveys'
                      : stageFilter === 'installation'
                        ? 'No pending installations'
                        : 'No pending field tasks'
                  }
                  description={
                    searchQuery.trim()
                      ? 'No orders matched your search query.'
                      : 'Orders dispatched for field survey or installation will appear here.'
                  }
                  icon={<Icon icon="info" />}
                  actions={
                    searchQuery.trim() ? (
                      <Button
                        variant="secondary"
                        label="Clear Search"
                        onClick={() => setSearchQuery('')}
                      />
                    ) : undefined
                  }
                />
              }
            />
            <TablePaginationFooter
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
              label="Field work queue pagination"
            />
          </>
        )}
      </VStack>

      {/* Installation Report Submission Dialog */}
      <Dialog
        isOpen={Boolean(activeOrder)}
        onOpenChange={(open) => {
          if (!open && !submitting) setActiveOrder(null);
        }}
        purpose="form"
        width={720}
      >
        <Layout
          header={
            <DialogHeader
              title={`Installation Report · ${activeOrder?.order.code ?? ''}`}
              onOpenChange={(open) => {
                if (!open && !submitting) setActiveOrder(null);
              }}
            />
          }
          content={
            <LayoutContent>
              {activeOrder && (
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Submission failed"
                    error={submitError}
                    onDismiss={() => setSubmitError(null)}
                  />
                  <FormLayout>
                    {activeOrder.requestedProductId != null ? (
                      <TextInput
                        label="Installed Router / Equipment"
                        value={
                          activeOrder.requestedProductName ||
                          `Equipment #${activeOrder.requestedProductId}`
                        }
                        description="Locked from Retail service order — cannot be changed."
                        isDisabled
                        onChange={() => {}}
                      />
                    ) : (
                      <Selector
                        label="Installed Equipment"
                        value={assignedProductId}
                        isDisabled={submitting}
                        onChange={setAssignedProductId}
                        options={[
                          { value: '', label: 'No equipment assigned' },
                          ...products.map((p) => ({
                            value: String(p.id),
                            label: `${p.name} (Stock: ${p.quantityInStock})`,
                          })),
                        ]}
                      />
                    )}
                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Serial Number"
                        placeholder="e.g. ONT-2026-0001"
                        isDisabled={submitting}
                        value={serialNumber}
                        onChange={setSerialNumber}
                      />
                      <TextInput
                        label="Quantity"
                        inputMode="numeric"
                        value={
                          activeOrder.requestedProductId != null
                            ? String(Math.max(1, activeOrder.order.request.connectionCount ?? 1))
                            : equipmentQuantity
                        }
                        isDisabled={activeOrder.requestedProductId != null || submitting}
                        onChange={
                          activeOrder.requestedProductId != null
                            ? () => {}
                            : setEquipmentQuantity
                        }
                      />
                    </Grid>

                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Port / Line Code"
                        placeholder="e.g. OLT-101-P04"
                        isDisabled={submitting}
                        value={portOrLineCode}
                        onChange={setPortOrLineCode}
                      />
                      <TextInput
                        label="Measured Speed (Kbps)"
                        inputMode="numeric"
                        placeholder="e.g. 128"
                        isDisabled={submitting}
                        value={measuredSpeedKbps}
                        onChange={setMeasuredSpeedKbps}
                      />
                    </Grid>

                    <VStack gap={2}>
                      <CheckboxInput
                        label="Line / signal test passed"
                        isDisabled={submitting}
                        value={signalTestPassed}
                        onChange={setSignalTestPassed}
                      />
                      <CheckboxInput
                        label="Customer signed handover acceptance"
                        isDisabled={submitting}
                        value={customerAccepted}
                        onChange={setCustomerAccepted}
                      />
                    </VStack>

                    <TextInput
                      label="Customer Representative Name"
                      isDisabled={submitting}
                      value={customerRep}
                      onChange={setCustomerRep}
                      isRequired
                    />

                    <TextArea
                      label="Handover Notes"
                      isDisabled={submitting}
                      value={handoverNote}
                      onChange={setHandoverNote}
                      placeholder="Location, Wi-Fi setup, or handover notes..."
                    />

                    <FileInput
                      label="Attachment (Photo / PDF)"
                      mode="dropzone"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      maxSize={MAX_ATTACHMENT_BYTES}
                      isRequired
                      isDisabled={submitting}
                      description="Required. Max 10 MB (PDF, JPG, PNG, WEBP)."
                      status={
                        attachmentError ? { type: 'error', message: attachmentError } : undefined
                      }
                      value={attachmentFile}
                      onChange={(fileOrFiles) => {
                        const nextFile = Array.isArray(fileOrFiles)
                          ? (fileOrFiles[0] ?? null)
                          : fileOrFiles;
                        setAttachmentFile(nextFile);
                        if (nextFile) setAttachmentError(null);
                      }}
                      width="100%"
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
                  isDisabled={submitting}
                  onClick={() => setActiveOrder(null)}
                />
                <Button
                  variant="primary"
                  label="Submit Installation Report"
                  isLoading={submitting}
                  isDisabled={submitting}
                  onClick={() => void handleSubmitInstall()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <OrderWorkflowDrawer
        orderCode={drawerCode}
        hidePricing
        onClose={() => setDrawerCode(null)}
        renderFooterActions={(wf) => {
          if (wf.order.status === 'SurveyPending') {
            return (
              <Button
                variant="primary"
                label="Submit Survey"
                href={getTechnicalSurveyRoute(wf.order.code)}
              />
            );
          }
          if (wf.order.status === 'ReadyForInstallation') {
            return (
              <Button
                variant="primary"
                label="Submit Install"
                onClick={() => {
                  setDrawerCode(null);
                  openInstallModal(wf);
                }}
              />
            );
          }
          return null;
        }}
      />
    </Card>
  );
}
