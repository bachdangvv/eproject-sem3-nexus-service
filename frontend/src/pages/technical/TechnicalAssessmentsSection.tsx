/**
 * Step 4 (Technical): Field Survey Queue (SurveyPending) and structured Survey Report submission
 * with proposed materials, recommended hardware, and optional file attachment archived in CustomerDocuments.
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
import { getTechnicalWorkflowQueue, submitSurveyReport } from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

interface MaterialDraft {
  itemName: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  note: string;
}

export function TechnicalAssessmentsSection({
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
  const [distanceMeters, setDistanceMeters] = useState('120');
  const [distanceOk, setDistanceOk] = useState(true);
  const [serverAvailable, setServerAvailable] = useState(true);
  const [landlineFeasible, setLandlineFeasible] = useState(true);
  const [recommendedProductId, setRecommendedProductId] = useState<string>('');
  const [proposedEquipmentFee, setProposedEquipmentFee] = useState('0');
  const [proposedInstallationFee, setProposedInstallationFee] = useState('0');
  const [siteNotes, setSiteNotes] = useState('');
  const [materials, setMaterials] = useState<MaterialDraft[]>([]);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    onRefreshingChange(true);
    setError(null);
    try {
      const [ordersData, equipData] = await Promise.all([
        getTechnicalWorkflowQueue('survey'),
        getTechnicalEquipment().catch(() => [] as EquipmentStockView[]),
      ]);
      setQueue(ordersData);
      setProducts(equipData.filter((p) => p.active));
      onCountChange(ordersData.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load field survey queue.');
    } finally {
      setLoading(false);
      onRefreshingChange(false);
    }
  }, [onCountChange, onRefreshingChange]);

  useEffect(() => {
    void load();
  }, [load, refreshTrigger]);

  const openSurveyModal = (wf: OrderWorkflowView) => {
    setActiveOrder(wf);
    setDistanceMeters('120');
    setDistanceOk(true);
    setServerAvailable(true);
    setLandlineFeasible(true);
    setRecommendedProductId(wf.requestedProductId ? String(wf.requestedProductId) : '');
    setProposedEquipmentFee('0');
    setProposedInstallationFee('0');
    setSiteNotes('');
    setMaterials([]);
    setAttachmentFile(null);
    setSubmitError(null);
  };

  const addMaterialRow = () => {
    setMaterials((prev) => [
      ...prev,
      { itemName: '', unit: 'm', quantity: '10', unitPrice: '1.50', note: '' },
    ]);
  };

  const updateMaterialRow = (index: number, patch: Partial<MaterialDraft>) => {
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
      const needsLandline =
        activeOrder.order.request.type === 'D' && !activeOrder.order.request.hasNexusLandline;
      const cleanedMaterials = materials
        .filter((m) => m.itemName.trim().length > 0)
        .map((m) => ({
          itemName: m.itemName.trim(),
          unit: m.unit.trim() || 'unit',
          quantity: Number(m.quantity) || 1,
          unitPrice: Number(m.unitPrice) || 0,
          note: m.note.trim() || null,
        }));

      await submitSurveyReport(
        activeOrder.order.code,
        {
          distanceMeters: distanceMeters.trim() ? Number(distanceMeters) : null,
          distanceOk,
          serverAvailable,
          landlineFeasible: needsLandline ? landlineFeasible : null,
          recommendedProductId: recommendedProductId ? Number(recommendedProductId) : null,
          proposedEquipmentFee: Math.max(0, Number(proposedEquipmentFee) || 0),
          proposedInstallationFee: Math.max(0, Number(proposedInstallationFee) || 0),
          siteNotes: siteNotes.trim(),
          materials: cleanedMaterials,
        },
        attachmentFile,
      );
      toast({
        body: `Submitted Survey Report for ${activeOrder.order.code}. Sent to Tech Lead for review & repricing.`,
      });
      setActiveOrder(null);
      await load();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit survey report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4}>
      <ApiErrorBanner title="Survey queue error" error={error} onDismiss={() => setError(null)} />

      {loading ? (
        <HStack gap={2} vAlign="center">
          <Spinner size="md" label="Loading..." />
          <Text type="supporting">Loading...</Text>
        </HStack>
      ) : queue.length === 0 ? (
        <Card padding={6}>
          <EmptyState title="No pending surveys" icon={<Icon icon="info" />} />
        </Card>
      ) : (
        <VStack gap={3}>
          {queue.map((wf) => {
            const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
            return (
              <Card key={wf.order.code} padding={4}>
                <VStack gap={3}>
                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <CopyableId value={wf.order.code} label="Order Code" />
                      <ServiceTypeToken type={wf.order.request.type} />
                      <OrderStatusPill status={wf.order.status} />
                      {lastSurvey?.decision === 'RejectedForResurvey' && (
                        <Token size="sm" color="red" label="Re-Survey Requested" />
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
                        label="Submit Survey"
                        onClick={() => openSurveyModal(wf)}
                      />
                    </HStack>
                  </HStack>

                  <MetadataList columns={2}>
                    <MetadataListItem label="Customer & Address">
                      {`${wf.order.request.customerName} · ${wf.order.request.address} (City ${wf.order.request.cityCode})`}
                    </MetadataListItem>
                    <MetadataListItem label="Plan & Requested Equipment">
                      {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1} · Equipment: ${wf.requestedProductName || 'None'} · Deposit Confirmed: ${formatUsd(wf.depositCollected)}`}
                    </MetadataListItem>
                    {lastSurvey?.reviewNote && (
                      <MetadataListItem label="Tech Lead Re-Survey Note">
                        {lastSurvey.reviewNote}
                      </MetadataListItem>
                    )}
                  </MetadataList>
                </VStack>
              </Card>
            );
          })}
        </VStack>
      )}

      {/* Step 4 Survey Report Dialog */}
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
              title={`Field Survey Report · ${activeOrder?.order.code ?? ''}`}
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
                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Loop / Cable Distance (meters)"
                        inputMode="decimal"
                        value={distanceMeters}
                        onChange={setDistanceMeters}
                      />
                      <Selector
                        label="Recommended Equipment (Modem / Router)"
                        value={recommendedProductId}
                        onChange={setRecommendedProductId}
                        options={[
                          { value: '', label: 'No equipment required' },
                          ...products.map((p) => ({
                            value: String(p.id),
                            label: `${p.name} (Stock: ${p.quantityInStock})`,
                          })),
                        ]}
                      />
                    </Grid>

                    <VStack gap={2}>
                      <CheckboxInput
                        label="Distance within feasible threshold"
                        value={distanceOk}
                        onChange={setDistanceOk}
                      />
                      <CheckboxInput
                        label="Server / distribution port available"
                        value={serverAvailable}
                        onChange={setServerAvailable}
                      />
                      {activeOrder.order.request.type === 'D' &&
                        !activeOrder.order.request.hasNexusLandline && (
                          <CheckboxInput
                            label="Landline pair feasible (required for Dial-Up)"
                            value={landlineFeasible}
                            onChange={setLandlineFeasible}
                          />
                        )}
                    </VStack>

                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Proposed Equipment Surcharge (USD)"
                        inputMode="decimal"
                        value={proposedEquipmentFee}
                        onChange={setProposedEquipmentFee}
                      />
                      <TextInput
                        label="Proposed Installation Fee (USD)"
                        inputMode="decimal"
                        value={proposedInstallationFee}
                        onChange={setProposedInstallationFee}
                      />
                    </Grid>

                    <Divider />
                    <HStack hAlign="between" vAlign="center">
                      <Text type="eyebrow">PROPOSED MATERIALS & EXTRA HARDWARE</Text>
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
                            placeholder="e.g. Drop Fiber Cable"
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
                              label="Price ($)"
                              inputMode="decimal"
                              value={m.unitPrice}
                              onChange={(v) => updateMaterialRow(idx, { unitPrice: v })}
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
                      label="Site Notes"
                      value={siteNotes}
                      onChange={setSiteNotes}
                      placeholder="Cable routing, junction box, or site notes..."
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
                  label="Submit Survey Report"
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
