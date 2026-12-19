/**
 * Step 7 (Technical): Field Installation Queue (ReadyForInstallation) and structured Installation & Handover Report
 * submission with equipment serial, delivered materials, signal test, and optional attachment archived in CustomerDocuments.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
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
  formatUsd,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import {
  getTechnicalWorkflowQueue,
  submitInstallationReport,
} from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

type InstallationQueueRow = OrderWorkflowView & Record<string, unknown> & { code: string };

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function TechnicalConnectionsSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: TechnicalSectionProps): JSX.Element {
  const toast = useToast();
  const [queue, setQueue] = useState<OrderWorkflowView[]>([]);
  const [products, setProducts] = useState<EquipmentStockView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);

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

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    onRefreshingChange(true);
    setError(null);
    try {
      const [ordersData, equipData] = await Promise.all([
        getTechnicalWorkflowQueue('installation'),
        getTechnicalEquipment().catch(() => [] as EquipmentStockView[]),
      ]);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setQueue(ordersData);
      setProducts(equipData.filter((p) => p.active));
      onCountChange(ordersData.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load installation queue.');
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

  const queueRows: InstallationQueueRow[] = useMemo(
    () => queue.map((wf) => ({ ...wf, code: wf.order.code })),
    [queue],
  );
  const pagination = useClientPagination(queueRows, { defaultPageSize: 10 });

  const openInstallModal = (wf: OrderWorkflowView) => {
    const approvedSurvey = wf.surveyReports
      .filter((r) => r.decision === 'Approved')
      .slice(-1)[0];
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

  const handleSubmit = async () => {
    if (!activeOrder || submittingRef.current || submitting) return;

    const repName = customerRep.trim();
    if (!repName) {
      setSubmitError('Customer Representative Name is required.');
      return;
    }

    const isLockedEquipment = activeOrder.requestedProductId != null;
    const lockedOrderQty = Math.max(1, activeOrder.order.request.connectionCount ?? 1);
    const parsedEqQty = isLockedEquipment ? lockedOrderQty : Number(equipmentQuantity.trim());
    if (!isLockedEquipment && (!equipmentQuantity.trim() || !Number.isInteger(parsedEqQty) || parsedEqQty < 1)) {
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
      const msg = 'Please upload an installation handover photo or signed PDF report before submitting.';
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

  const columns: TableColumn<InstallationQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(215),
      renderCell: (wf) => {
        const lastInstall = wf.installationReports[wf.installationReports.length - 1];
        return (
          <VStack gap={1}>
            <CopyableId value={wf.order.code} label="Order Code" />
            <HStack gap={1.5} vAlign="center" wrap="wrap">
              <ServiceTypeToken type={wf.order.request.type} />
              <OrderStatusPill status={wf.order.status} />
              {lastInstall?.decision === 'RejectedForRework' && (
                <Token size="sm" color="red" label="Rework Requested" />
              )}
            </HStack>
          </VStack>
        );
      },
    },
    {
      key: 'customer',
      header: 'Customer & Address',
      width: proportional(1.4, { minWidth: 200 }),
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
      key: 'equipment',
      header: 'Equipment & Stage 2',
      width: proportional(1.5, { minWidth: 210 }),
      renderCell: (wf) => {
        const lastInstall = wf.installationReports[wf.installationReports.length - 1];
        const approvedSurvey = wf.surveyReports.filter((r) => r.decision === 'Approved').slice(-1)[0];
        return (
          <VStack gap={0.5}>
            <Text hasTabularNumbers>
              {`${approvedSurvey?.recommendedProductName || wf.requestedProductName || 'None'} × ${wf.order.request.connectionCount ?? 1}`}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              {`Stage 2 Paid: ${formatUsd(wf.additionalChargePaid)}`}
            </Text>
            {lastInstall?.reviewNote && (
              <Text type="supporting">{`Tech Lead rework note: ${lastInstall.reviewNote}`}</Text>
            )}
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(195),
      align: 'end',
      renderCell: (wf) => {
        const menuItems: DropdownMenuOption[] = [
          {
            id: 'workflow',
            label: 'View Workflow',
            onClick: () => setDrawerCode(wf.order.code),
          },
        ];
        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            <Button
              size="sm"
              variant="primary"
              label="Submit Installation"
              onClick={() => openInstallModal(wf)}
            >
              Submit Install
            </Button>
            <MoreMenu
              size="sm"
              variant="ghost"
              alignment="end"
              label="More actions"
              items={menuItems}
            />
          </HStack>
        );
      },
    },
  ];

  return (
    <VStack gap={4}>
      <ApiErrorBanner title="Installation queue error" error={error} onDismiss={() => setError(null)} />

      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="md" label="Loading..." />
          <Text type="supporting">Loading...</Text>
        </HStack>
      ) : queue.length === 0 ? (
        <Card padding={6}>
          <EmptyState title="No pending installations" icon={<Icon icon="info" />} />
        </Card>
      ) : (
        <Card padding={4}>
          <VStack gap={3}>
            <Table<InstallationQueueRow>
              aria-label="Pending Installations"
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
              label="Installation queue pagination"
            />
          </VStack>
        </Card>
      )}

      {/* Step 7 Installation Report Dialog */}
      <Dialog
        isOpen={Boolean(activeOrder)}
        onOpenChange={(open) => {
          if (!open && !submitting) setActiveOrder(null);
        }}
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
                          activeOrder.requestedProductId != null ? () => {} : setEquipmentQuantity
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
                      status={attachmentError ? { type: 'error', message: attachmentError } : undefined}
                      value={attachmentFile}
                      onChange={(fileOrFiles) => {
                        const nextFile = Array.isArray(fileOrFiles) ? (fileOrFiles[0] ?? null) : fileOrFiles;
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
                  onClick={() => void handleSubmit()}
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
