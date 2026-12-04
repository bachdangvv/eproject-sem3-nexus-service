/**
 * Step 7 (Technical): Field Installation Queue (ReadyForInstallation) and structured Installation & Handover Report
 * submission with equipment serial, delivered materials, signal test, and optional attachment archived in CustomerDocuments.
 */
import { useCallback, useEffect, useState, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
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
import { getTechnicalEquipment } from '../../services/inventoryApi';
import {
  getTechnicalWorkflowQueue,
  submitInstallationReport,
} from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

interface DeliveredMaterialDraft {
  itemName: string;
  unit: string;
  quantity: string;
  note: string;
}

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

  const load = useCallback(async () => {
    setLoading(true);
    onRefreshingChange(true);
    setError(null);
    try {
      const [ordersData, equipData] = await Promise.all([
        getTechnicalWorkflowQueue('installation'),
        getTechnicalEquipment().catch(() => [] as EquipmentStockView[]),
      ]);
      setQueue(ordersData);
      setProducts(equipData.filter((p) => p.active));
      onCountChange(ordersData.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load installation queue.');
    } finally {
      setLoading(false);
      onRefreshingChange(false);
    }
  }, [onCountChange, onRefreshingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openInstallModal = (wf: OrderWorkflowView) => {
    const approvedSurvey = wf.surveyReports
      .filter((r) => r.decision === 'Approved')
      .slice(-1)[0];
    const defaultProduct = approvedSurvey?.recommendedProductId ?? wf.requestedProductId;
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
    setMaterials((prev) => [...prev, { itemName: '', unit: 'unit', quantity: '1', note: '' }]);
  };

  const updateMaterialRow = (index: number, patch: Partial<DeliveredMaterialDraft>) => {
    setMaterials((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const removeMaterialRow = (index: number) => {
    setMaterials((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async () => {
    if (!activeOrder) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const cleanedMaterials = materials
        .filter((m) => m.itemName.trim().length > 0)
        .map((m) => ({
          itemName: m.itemName.trim(),
          unit: m.unit.trim() || 'unit',
          quantity: Number(m.quantity) || 1,
          note: m.note.trim() || null,
        }));

      await submitInstallationReport(
        activeOrder.order.code,
        {
          assignedProductId: assignedProductId ? Number(assignedProductId) : null,
          serialNumber: serialNumber.trim() || null,
          equipmentQuantity: Math.max(1, Number(equipmentQuantity) || 1),
          portOrLineCode: portOrLineCode.trim() || null,
          signalTestPassed,
          measuredSpeedKbps: measuredSpeedKbps.trim() ? Number(measuredSpeedKbps) : null,
          signalNote: signalNote.trim(),
          customerRepresentative: customerRep.trim(),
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
        <VStack gap={3}>
          {queue.map((wf) => {
            const lastInstall = wf.installationReports[wf.installationReports.length - 1];
            const approvedSurvey = wf.surveyReports.filter((r) => r.decision === 'Approved').slice(-1)[0];
            return (
              <Card key={wf.order.code} padding={4}>
                <VStack gap={3}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <CopyableId value={wf.order.code} label="Order Code" />
                      <ServiceTypeToken type={wf.order.request.type} />
                      <OrderStatusPill status={wf.order.status} />
                      {lastInstall?.decision === 'RejectedForRework' && (
                        <Token size="sm" color="red" label="Rework Requested" />
                      )}
                    </HStack>
                    <HStack gap={2} wrap="wrap">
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
                  </HStack>

                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer & Address">
                      {`${wf.order.request.customerName} · ${wf.order.request.address} (City ${wf.order.request.cityCode})`}
                    </MetadataListItem>
                    <MetadataListItem label="Approved Equipment & Stage 2 Settled">
                      {`${approvedSurvey?.recommendedProductName || wf.requestedProductName || 'None'} × ${wf.order.request.connectionCount ?? 1} · Stage 2 Paid: ${formatUsd(wf.additionalChargePaid)}`}
                    </MetadataListItem>
                    {lastInstall?.reviewNote && (
                      <MetadataListItem label="Tech Lead Rework Note">
                        {lastInstall.reviewNote}
                      </MetadataListItem>
                    )}
                  </MetadataList>
                </VStack>
              </Card>
            );
          })}
        </VStack>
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

                    {materials.map((m, idx) => (
                      <VStack key={idx} gap={2}>
                        <Grid columns={{ minWidth: 160, max: 2 }} gap={2} align="end">
                          <TextInput
                            label="Material Name"
                            value={m.itemName}
                            onChange={(v) => updateMaterialRow(idx, { itemName: v })}
                          />
                          <Grid columns={{ minWidth: 70, max: 4 }} gap={2} align="end">
                            <TextInput
                              label="Unit"
                              value={m.unit}
                              onChange={(v) => updateMaterialRow(idx, { unit: v })}
                            />
                            <TextInput
                              label="Qty"
                              inputMode="decimal"
                              value={m.quantity}
                              onChange={(v) => updateMaterialRow(idx, { quantity: v })}
                            />
                            <TextInput
                              label="Note"
                              value={m.note}
                              onChange={(v) => updateMaterialRow(idx, { note: v })}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              label="Remove"
                              onClick={() => removeMaterialRow(idx)}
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

                    <VStack gap={1}>
                      <Text type="supporting">Attachment (Photo / PDF)</Text>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
                      />
                    </VStack>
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
