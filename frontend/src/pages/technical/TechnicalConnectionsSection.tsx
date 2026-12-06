/**
 * Step 7 (Technical): Field Installation Queue (ReadyForInstallation) and structured Installation & Handover Report
 * submission with equipment serial, delivered materials, signal test, and optional attachment archived in CustomerDocuments.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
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

interface DeliveredMaterialDraft {
  uid: string;
  itemName: string;
  unit: string;
  quantity: string;
  note: string;
}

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
  const [signalNote, setSignalNote] = useState('');
  const [customerRep, setCustomerRep] = useState('');
  const [customerAccepted, setCustomerAccepted] = useState(true);
  const [handoverNote, setHandoverNote] = useState('');
  const [materials, setMaterials] = useState<DeliveredMaterialDraft[]>([]);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const nextMaterialUidRef = useRef(1);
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
    const defaultProduct = approvedSurvey ? approvedSurvey.recommendedProductId : wf.requestedProductId;
    setActiveOrder(wf);
    setAssignedProductId(defaultProduct ? String(defaultProduct) : '');
    setSerialNumber('');
    setEquipmentQuantity(String(wf.order.request.connectionCount ?? 1));
    setPortOrLineCode('');
    setSignalTestPassed(true);
    setMeasuredSpeedKbps('');
    setSignalNote('');
    setCustomerRep(wf.order.request.customerName);
    setCustomerAccepted(true);
    setHandoverNote('');
    setMaterials(
      (approvedSurvey?.materials ?? [])
        .filter((m) => m.approvedQuantity > 0)
        .map((m) => ({
          uid: `dmat-${nextMaterialUidRef.current++}`,
          itemName: m.itemName,
          unit: m.unit,
          quantity: String(m.approvedQuantity),
          note: m.note ?? '',
        })),
    );
    setAttachmentFile(null);
    setSubmitError(null);
  };

  const addMaterialRow = () => {
    const uid = `dmat-${nextMaterialUidRef.current++}`;
    setMaterials((prev) => [...prev, { uid, itemName: '', unit: 'unit', quantity: '1', note: '' }]);
  };

  const updateMaterialRow = (uid: string, patch: Partial<Omit<DeliveredMaterialDraft, 'uid'>>) => {
    setMaterials((prev) => prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row)));
  };

  const removeMaterialRow = (uid: string) => {
    setMaterials((prev) => prev.filter((row) => row.uid !== uid));
  };

  const handleSubmit = async () => {
    if (!activeOrder) return;

    const repName = customerRep.trim();
    if (!repName) {
      setSubmitError('Customer Representative Name is required.');
      return;
    }

    const parsedEqQty = Number(equipmentQuantity.trim());
    if (!equipmentQuantity.trim() || !Number.isInteger(parsedEqQty) || parsedEqQty < 1) {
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

    const cleanedMaterials: Array<{
      itemName: string;
      unit: string;
      quantity: number;
      note: string | null;
    }> = [];
    for (const m of materials) {
      const itemName = m.itemName.trim();
      if (!itemName) continue;
      const qty = Number(m.quantity.trim());
      if (!m.quantity.trim() || !Number.isFinite(qty) || qty <= 0) {
        setSubmitError(`Quantity for material "${itemName}" must be a positive number.`);
        return;
      }
      cleanedMaterials.push({
        itemName,
        unit: m.unit.trim() || 'unit',
        quantity: qty,
        note: m.note.trim() || null,
      });
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitInstallationReport(
        activeOrder.order.code,
        {
          assignedProductId: assignedProductId ? Number(assignedProductId) : null,
          serialNumber: serialNumber.trim() || null,
          equipmentQuantity: parsedEqQty,
          portOrLineCode: portOrLineCode.trim() || null,
          signalTestPassed,
          measuredSpeedKbps: parsedSpeed,
          signalNote: signalNote.trim(),
          customerRepresentative: repName,
          customerAccepted,
          handoverNote: handoverNote.trim(),
          materials: cleanedMaterials,
        },
        attachmentFile,
      );
      toast({
        body: `Submitted Installation Report for ${activeOrder.order.code}. Sent to Tech Lead for activation.`,
      });
      setActiveOrder(null);
      await load();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit installation report.');
    } finally {
      setSubmitting(false);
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
      header: 'Approved Equipment & Stage 2',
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
      width: pixel(235),
      align: 'end',
      renderCell: (wf) => (
        <HStack gap={1.5} hAlign="end" vAlign="center" wrap="wrap">
          <Button
            size="sm"
            variant="secondary"
            label="Workflow"
            onClick={() => setDrawerCode(wf.order.code)}
          />
          <Button
            size="sm"
            variant="primary"
            label="Submit Installation"
            onClick={() => openInstallModal(wf)}
          />
        </HStack>
      ),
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
                    <Selector
                      label="Installed Equipment"
                      value={assignedProductId}
                      onChange={setAssignedProductId}
                      options={[
                        { value: '', label: 'No equipment assigned' },
                        ...products.map((p) => ({
                          value: String(p.id),
                          label: `${p.name} (Stock: ${p.quantityInStock})`,
                        })),
                      ]}
                    />
                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Serial Number"
                        placeholder="e.g. ONT-2026-0001"
                        value={serialNumber}
                        onChange={setSerialNumber}
                      />
                      <TextInput
                        label="Quantity"
                        inputMode="numeric"
                        value={equipmentQuantity}
                        onChange={setEquipmentQuantity}
                      />
                    </Grid>

                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Port / Line Code"
                        placeholder="e.g. OLT-101-P04"
                        value={portOrLineCode}
                        onChange={setPortOrLineCode}
                      />
                      <TextInput
                        label="Measured Speed (Kbps)"
                        inputMode="numeric"
                        placeholder="e.g. 128"
                        value={measuredSpeedKbps}
                        onChange={setMeasuredSpeedKbps}
                      />
                    </Grid>

                    <VStack gap={2}>
                      <CheckboxInput
                        label="Line / signal test passed"
                        value={signalTestPassed}
                        onChange={setSignalTestPassed}
                      />
                      <CheckboxInput
                        label="Customer signed handover acceptance"
                        value={customerAccepted}
                        onChange={setCustomerAccepted}
                      />
                    </VStack>

                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Customer Representative Name"
                        value={customerRep}
                        onChange={setCustomerRep}
                        isRequired
                      />
                      <TextInput
                        label="Signal / Test Note"
                        value={signalNote}
                        onChange={setSignalNote}
                        placeholder="e.g. -17 dBm optical power, 0% loss"
                      />
                    </Grid>

                    <Divider />
                    <HStack hAlign="between" vAlign="center">
                      <Text type="eyebrow">MATERIALS PROVIDED TO CUSTOMER</Text>
                      <Button
                        size="sm"
                        variant="secondary"
                        label="+ Add Material"
                        onClick={addMaterialRow}
                      />
                    </HStack>

                    {materials.map((m) => (
                      <VStack key={m.uid} gap={2}>
                        <Grid columns={{ minWidth: 160, max: 2 }} gap={2} align="end">
                          <TextInput
                            label="Material Name"
                            value={m.itemName}
                            onChange={(v) => updateMaterialRow(m.uid, { itemName: v })}
                          />
                          <Grid columns={{ minWidth: 70, max: 4 }} gap={2} align="end">
                            <TextInput
                              label="Unit"
                              value={m.unit}
                              onChange={(v) => updateMaterialRow(m.uid, { unit: v })}
                            />
                            <TextInput
                              label="Qty"
                              inputMode="decimal"
                              value={m.quantity}
                              onChange={(v) => updateMaterialRow(m.uid, { quantity: v })}
                            />
                            <TextInput
                              label="Note"
                              value={m.note}
                              onChange={(v) => updateMaterialRow(m.uid, { note: v })}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              label="Remove"
                              onClick={() => removeMaterialRow(m.uid)}
                            />
                          </Grid>
                        </Grid>
                      </VStack>
                    ))}

                    <TextArea
                      label="Handover Notes"
                      value={handoverNote}
                      onChange={setHandoverNote}
                      placeholder="Location, Wi-Fi setup, or handover notes..."
                    />

                    <FileInput
                      label="Attachment (Photo / PDF)"
                      mode="dropzone"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      maxSize={MAX_ATTACHMENT_BYTES}
                      description="Optional. Max 10 MB (PDF, JPG, PNG, WEBP)."
                      value={attachmentFile}
                      onChange={(fileOrFiles) =>
                        setAttachmentFile(
                          Array.isArray(fileOrFiles) ? (fileOrFiles[0] ?? null) : fileOrFiles,
                        )
                      }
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
