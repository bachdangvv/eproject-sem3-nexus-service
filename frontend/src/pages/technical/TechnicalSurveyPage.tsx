/**
 * Step 4 (Technical): Dedicated full-page Field Survey Report submission view for an order
 * in SurveyPending, including proposed materials, hardware recommendation, and file attachment.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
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
  formatOrderStatusLabel,
  formatUsd,
} from '../../components/StatusViews';
import {
  EXTRA_CABLE_ITEM_NAME,
  EXTRA_CABLE_RATE_PER_METER_USD,
  SERVICE_TAX_RATE,
  computeExtraCableFee,
} from '../../data/tariffs';
import { RoutePath, useRouter } from '../../router/router';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import { getOrderWorkflow, submitSurveyReport } from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';

interface MaterialDraft {
  uid: string;
  itemName: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  note: string;
}

const USD_AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function parseNonNegativeUsd(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !USD_AMOUNT_REGEX.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function TechnicalSurveyPage({ orderCode }: { orderCode: string }): JSX.Element {
  const { navigate } = useRouter();
  const toast = useToast();

  const [workflow, setWorkflow] = useState<OrderWorkflowView | null>(null);
  const [products, setProducts] = useState<EquipmentStockView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [equipmentWarning, setEquipmentWarning] = useState<string | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [prevOrderCode, setPrevOrderCode] = useState(orderCode);

  const [distanceMeters, setDistanceMeters] = useState('');
  const [distanceOk, setDistanceOk] = useState(true);
  const [serverAvailable, setServerAvailable] = useState(true);
  const [landlineFeasible, setLandlineFeasible] = useState(true);
  const [recommendedProductId, setRecommendedProductId] = useState<string>('');
  const [proposedEquipmentFee, setProposedEquipmentFee] = useState('0');
  const [proposedInstallationFee, setProposedInstallationFee] = useState('0');
  const [siteNotes, setSiteNotes] = useState('');
  const [extraCableMeters, setExtraCableMeters] = useState('');
  const [materials, setMaterials] = useState<MaterialDraft[]>([]);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (prevOrderCode !== orderCode) {
    setPrevOrderCode(orderCode);
    setWorkflow(null);
    setDrawerOpen(false);
    setLoadError(null);
    setSubmitError(null);
    setEquipmentWarning(null);
    setLoading(true);
  }

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const nextMaterialUidRef = useRef(1);
  const submittingRef = useRef(false);
  const populatedOrderCodeRef = useRef<string | null>(null);
  const dirtyOrderCodeRef = useRef<string | null>(null);

  const markDirty = useCallback(() => {
    dirtyOrderCodeRef.current = orderCode;
  }, [orderCode]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
    };
  }, []);

  const populateFormFromWorkflow = useCallback(
    (
      wf: OrderWorkflowView,
      activeProducts: EquipmentStockView[],
      equipmentLoadFailed: boolean,
    ) => {
      const prevSurvey = wf.surveyReports[wf.surveyReports.length - 1];
      const candidateProductId = prevSurvey
        ? prevSurvey.recommendedProductId
        : wf.requestedProductId;
      const candidateProductName = prevSurvey
        ? prevSurvey.recommendedProductName
        : wf.requestedProductName;

      let resolvedProductId = '';
      let nextEquipmentWarning: string | null = null;
      if (equipmentLoadFailed) {
        nextEquipmentWarning =
          'Unable to load active equipment catalog. Refresh to retry before selecting recommended hardware.';
      } else if (candidateProductId != null) {
        if (activeProducts.some((p) => p.id === candidateProductId)) {
          resolvedProductId = String(candidateProductId);
        } else {
          nextEquipmentWarning = `Previously selected equipment "${candidateProductName || `#${candidateProductId}`}" is no longer active in inventory and has been cleared. Choose an active replacement or leave "No equipment required".`;
        }
      }

      if (prevSurvey) {
        setDistanceMeters(prevSurvey.distanceMeters != null ? String(prevSurvey.distanceMeters) : '');
        setDistanceOk(prevSurvey.distanceOk);
        setServerAvailable(prevSurvey.serverAvailable);
        setLandlineFeasible(prevSurvey.landlineFeasible ?? true);
        setRecommendedProductId(resolvedProductId);
        setProposedEquipmentFee(String(prevSurvey.proposedEquipmentFee));
        setProposedInstallationFee(String(prevSurvey.proposedInstallationFee));
        setSiteNotes(prevSurvey.siteNotes ?? '');

        const isExtraCableRow = (m: (typeof prevSurvey.materials)[number]) =>
          m.itemName === EXTRA_CABLE_ITEM_NAME &&
          m.unit.toLowerCase() === 'm' &&
          Math.abs(m.unitPrice - EXTRA_CABLE_RATE_PER_METER_USD) < 0.0001;

        const extraCableItem = prevSurvey.materials.find(isExtraCableRow);
        setExtraCableMeters(extraCableItem ? String(extraCableItem.quantity) : '');
        setMaterials(
          prevSurvey.materials
            .filter((m) => m.id !== extraCableItem?.id)
            .map((m) => ({
              uid: `mat-${nextMaterialUidRef.current++}`,
              itemName: m.itemName,
              unit: m.unit,
              quantity: String(m.quantity),
              unitPrice: String(m.unitPrice),
              note: m.note ?? '',
            })),
        );
      } else {
        setDistanceMeters('');
        setDistanceOk(true);
        setServerAvailable(true);
        setLandlineFeasible(true);
        setRecommendedProductId(resolvedProductId);
        setProposedEquipmentFee('0');
        setProposedInstallationFee('0');
        setSiteNotes('');
        setExtraCableMeters('');
        setMaterials([]);
      }
      setEquipmentWarning(nextEquipmentWarning);
      setAttachmentFile(null);
      setSubmitError(null);
    },
    [],
  );

  const load = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      let equipmentLoadFailed = false;
      const [wfData, equipData] = await Promise.all([
        getOrderWorkflow(orderCode),
        getTechnicalEquipment().catch(() => {
          equipmentLoadFailed = true;
          return [] as EquipmentStockView[];
        }),
      ]);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      const activeProducts = equipData.filter((p) => p.active);
      setWorkflow(wfData);
      setProducts(activeProducts);
      const alreadyPopulated = populatedOrderCodeRef.current === orderCode;
      const isDirty = dirtyOrderCodeRef.current === orderCode;
      if (!alreadyPopulated || !isDirty) {
        populateFormFromWorkflow(wfData, activeProducts, equipmentLoadFailed);
        populatedOrderCodeRef.current = orderCode;
        dirtyOrderCodeRef.current = null;
      } else if (equipmentLoadFailed) {
        setEquipmentWarning(
          'Unable to load active equipment catalog. Refresh to retry before selecting recommended hardware.',
        );
      }
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Unable to load order workflow.');
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [orderCode, populateFormFromWorkflow]);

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

  const prevSurvey = workflow
    ? workflow.surveyReports[workflow.surveyReports.length - 1] ?? null
    : null;
  const isEditable = workflow?.order.status === 'SurveyPending';
  const inputsDisabled = submitting || !isEditable;

  const proposedPreview = useMemo(() => {
    const equip = Math.max(0, Number(proposedEquipmentFee) || 0);
    const install = Math.max(0, Number(proposedInstallationFee) || 0);
    const extraMeters = Math.max(0, Number(extraCableMeters) || 0);
    const extraCableFee = computeExtraCableFee(extraMeters);
    let otherMatTotal = 0;
    for (const m of materials) {
      if (!m.itemName.trim()) continue;
      const q = Math.max(0, Number(m.quantity) || 0);
      const p = Math.max(0, Number(m.unitPrice) || 0);
      otherMatTotal += Math.round(q * p * 100) / 100;
    }
    const matTotal = Math.round((extraCableFee + otherMatTotal) * 100) / 100;
    const subtotal = Math.round((equip + install + matTotal) * 100) / 100;
    const tax = Math.round(subtotal * SERVICE_TAX_RATE * 100) / 100;
    const total = Math.round((subtotal + tax) * 100) / 100;
    return { equip, install, extraMeters, extraCableFee, otherMatTotal, matTotal, subtotal, tax, total };
  }, [extraCableMeters, materials, proposedEquipmentFee, proposedInstallationFee]);

  const addMaterialRow = () => {
    markDirty();
    const uid = `mat-${nextMaterialUidRef.current++}`;
    setMaterials((prev) => [
      ...prev,
      { uid, itemName: '', unit: 'm', quantity: '10', unitPrice: '1.50', note: '' },
    ]);
  };

  const updateMaterialRow = (uid: string, patch: Partial<Omit<MaterialDraft, 'uid'>>) => {
    markDirty();
    setMaterials((prev) => prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row)));
  };

  const removeMaterialRow = (uid: string) => {
    markDirty();
    setMaterials((prev) => prev.filter((row) => row.uid !== uid));
  };

  const reportSubmitError = (message: string) => {
    setSubmitError(message);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    if (!workflow || !isEditable || submittingRef.current || submitting) return;

    let parsedDistance: number | null = null;
    if (distanceMeters.trim()) {
      const dist = Number(distanceMeters.trim());
      if (!Number.isFinite(dist) || dist < 0) {
        reportSubmitError('Loop / Cable Distance must be a valid non-negative number.');
        return;
      }
      parsedDistance = dist;
    }

    const equipFee = parseNonNegativeUsd(proposedEquipmentFee);
    if (equipFee === null) {
      reportSubmitError('Proposed Equipment Surcharge must be a valid non-negative USD amount (up to 2 decimals).');
      return;
    }
    const installFee = parseNonNegativeUsd(proposedInstallationFee);
    if (installFee === null) {
      reportSubmitError('Proposed Installation Fee must be a valid non-negative USD amount (up to 2 decimals).');
      return;
    }

    let parsedExtraMeters = 0;
    if (extraCableMeters.trim()) {
      const parsed = parseNonNegativeUsd(extraCableMeters);
      if (parsed === null) {
        reportSubmitError('Extra Cable Pulling (meters) must be a valid non-negative number (up to 2 decimals).');
        return;
      }
      parsedExtraMeters = parsed;
    }

    const cleanedMaterials: Array<{
      itemName: string;
      unit: string;
      quantity: number;
      unitPrice: number;
      note: string | null;
    }> = [];
    if (parsedExtraMeters > 0) {
      cleanedMaterials.push({
        itemName: EXTRA_CABLE_ITEM_NAME,
        unit: 'm',
        quantity: parsedExtraMeters,
        unitPrice: EXTRA_CABLE_RATE_PER_METER_USD,
        note: 'Auto-calculated at $1.00 per 10m ($0.10/m)',
      });
    }
    for (const m of materials) {
      const itemName = m.itemName.trim();
      if (!itemName) continue;
      const qty = Number(m.quantity.trim());
      if (!m.quantity.trim() || !Number.isFinite(qty) || qty <= 0) {
        reportSubmitError(`Quantity for material "${itemName}" must be a positive number.`);
        return;
      }
      const unitPrice = parseNonNegativeUsd(m.unitPrice);
      if (unitPrice === null) {
        reportSubmitError(`Unit price for material "${itemName}" must be a valid non-negative USD amount (up to 2 decimals).`);
        return;
      }
      cleanedMaterials.push({
        itemName,
        unit: m.unit.trim() || 'unit',
        quantity: qty,
        unitPrice,
        note: m.note.trim() || null,
      });
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const needsLandline =
        workflow.order.request.type === 'D' && !workflow.order.request.hasNexusLandline;

      await submitSurveyReport(
        workflow.order.code,
        {
          distanceMeters: parsedDistance,
          distanceOk,
          serverAvailable,
          landlineFeasible: needsLandline ? landlineFeasible : null,
          recommendedProductId: recommendedProductId ? Number(recommendedProductId) : null,
          proposedEquipmentFee: equipFee,
          proposedInstallationFee: installFee,
          siteNotes: siteNotes.trim(),
          materials: cleanedMaterials,
        },
        attachmentFile,
      );
      if (!isMountedRef.current) return;
      dirtyOrderCodeRef.current = null;
      toast({
        body: `Submitted Survey Report for ${workflow.order.code}. Sent to Tech Lead for review & repricing.`,
      });
      navigate(RoutePath.TECHNICAL_ASSESSMENTS);
    } catch (err) {
      if (!isMountedRef.current) return;
      reportSubmitError(err instanceof Error ? err.message : 'Unable to submit survey report.');
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              size="sm"
              variant="secondary"
              label="Back to Surveys"
              isDisabled={submitting}
              href={RoutePath.TECHNICAL_ASSESSMENTS}
            />
            <Token size="sm" color="blue" label="Technical" />
            <Heading level={1}>Field Survey Report</Heading>
            <CopyableId value={workflow?.order.code ?? orderCode} label="Order Code" />
          </HStack>

          <HStack gap={2} vAlign="center" wrap="wrap">
            {workflow && (
              <>
                <ServiceTypeToken type={workflow.order.request.type} />
                <OrderStatusPill status={workflow.order.status} />
                <Button
                  size="sm"
                  variant="secondary"
                  label="Workflow"
                  onClick={() => setDrawerOpen(true)}
                />
              </>
            )}
            <Button
              size="sm"
              variant="secondary"
              label="Refresh"
              isLoading={loading}
              isDisabled={loading || submitting}
              onClick={() => setRefreshTrigger((prev) => prev + 1)}
            />
          </HStack>
        </HStack>
      </Card>

      {loading && !workflow ? (
        <Card padding={6}>
          <HStack gap={2} vAlign="center">
            <Spinner size="md" label="Loading survey order..." />
            <Text type="supporting">Loading order details...</Text>
          </HStack>
        </Card>
      ) : loadError && !workflow ? (
        <VStack gap={4}>
          <ApiErrorBanner
            title="Unable to load survey order"
            error={loadError}
            onDismiss={() => setLoadError(null)}
          />
          <Card padding={6}>
            <EmptyState
              title="Order unavailable"
              description="Return to the field survey queue or retry loading this order."
              icon={<Icon icon="warning" />}
              actions={
                <HStack gap={2} wrap="wrap">
                  <Button
                    variant="secondary"
                    label="Back to Surveys"
                    href={RoutePath.TECHNICAL_ASSESSMENTS}
                  />
                  <Button
                    variant="primary"
                    label="Retry"
                    onClick={() => setRefreshTrigger((prev) => prev + 1)}
                  />
                </HStack>
              }
            />
          </Card>
        </VStack>
      ) : workflow ? (
        <VStack gap={5}>
          <ApiErrorBanner
            title="Unable to refresh order"
            error={loadError}
            onDismiss={() => setLoadError(null)}
          />
          <ApiErrorBanner
            title="Submission failed"
            error={submitError}
            onDismiss={() => setSubmitError(null)}
          />

          {equipmentWarning && (
            <Banner
              status="warning"
              container="card"
              collapsible={false}
              title="Equipment catalog notice"
              description={equipmentWarning}
              isDismissable
              onDismiss={() => setEquipmentWarning(null)}
            />
          )}

          {prevSurvey?.decision === 'RejectedForResurvey' && prevSurvey.reviewNote && (
            <Banner
              status="warning"
              container="card"
              collapsible={false}
              title="Re-survey requested by Tech Lead"
              description={prevSurvey.reviewNote}
            />
          )}

          {!isEditable && (
            <Banner
              status="info"
              container="card"
              collapsible={false}
              title="Survey not currently editable"
              description={`Order ${workflow.order.code} is currently in status "${formatOrderStatusLabel(workflow.order.status)}". Only orders in Survey Pending can submit a Field Survey Report.`}
            />
          )}

          <Card padding={4}>
            <MetadataList columns="multi" title={<Heading level={2}>Order Context</Heading>}>
              <MetadataListItem label="Customer">
                {workflow.order.request.customerName}
              </MetadataListItem>
              <MetadataListItem label="Installation Address">
                {`${workflow.order.request.address} (City ${workflow.order.request.cityCode})`}
              </MetadataListItem>
              <MetadataListItem label="Plan & Lines">
                {`${workflow.order.request.planName} × ${workflow.order.request.connectionCount ?? 1}`}
              </MetadataListItem>
              <MetadataListItem label="Requested Equipment">
                {workflow.requestedProductName || 'None'}
              </MetadataListItem>
              <MetadataListItem label="Deposit Confirmed">
                {formatUsd(workflow.depositCollected)}
              </MetadataListItem>
            </MetadataList>
          </Card>

          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={2}>Feasibility & Equipment</Heading>
              <FormLayout>
                <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
                  <TextInput
                    label="Loop / Cable Distance (meters)"
                    placeholder="e.g. 120"
                    inputMode="decimal"
                    value={distanceMeters}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setDistanceMeters(v);
                    }}
                  />
                  <Selector
                    label="Recommended Equipment (Modem / Router)"
                    value={recommendedProductId}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setRecommendedProductId(v);
                    }}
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
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setDistanceOk(v);
                    }}
                  />
                  <CheckboxInput
                    label="Server / distribution port available"
                    value={serverAvailable}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setServerAvailable(v);
                    }}
                  />
                  {workflow.order.request.type === 'D' &&
                    !workflow.order.request.hasNexusLandline && (
                      <CheckboxInput
                        label="Landline pair feasible (required for Dial-Up)"
                        value={landlineFeasible}
                        isDisabled={inputsDisabled}
                        onChange={(v) => {
                          markDirty();
                          setLandlineFeasible(v);
                        }}
                      />
                    )}
                </VStack>

                <Grid columns={{ minWidth: 220, max: 2 }} gap={4}>
                  <TextInput
                    label="Proposed Equipment Surcharge (USD)"
                    inputMode="decimal"
                    value={proposedEquipmentFee}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setProposedEquipmentFee(v);
                    }}
                  />
                  <TextInput
                    label="Proposed Installation Fee (USD)"
                    inputMode="decimal"
                    value={proposedInstallationFee}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setProposedInstallationFee(v);
                    }}
                  />
                </Grid>
              </FormLayout>
            </VStack>
          </Card>

          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={2}>Proposed Materials & Charges</Heading>

              <Grid columns={{ minWidth: 220, max: 2 }} gap={4} align="end">
                <TextInput
                  label="Extra Cable Pulling (meters)"
                  placeholder="e.g. 13"
                  description="Auto-priced at $1.00 per 10m ($0.10/m, pro-rated)."
                  inputMode="decimal"
                  value={extraCableMeters}
                  isDisabled={inputsDisabled}
                  onChange={(v) => {
                    markDirty();
                    setExtraCableMeters(v);
                  }}
                />
                <Section variant="muted" padding={3}>
                  <VStack gap={0.5}>
                    <Text type="eyebrow">AUTO-CALCULATED CABLE FEE</Text>
                    <Text weight="bold" hasTabularNumbers>
                      {proposedPreview.extraMeters > 0
                        ? `${proposedPreview.extraMeters} m × $0.10/m = ${formatUsd(proposedPreview.extraCableFee)}`
                        : '$0.00 (0 m)'}
                    </Text>
                  </VStack>
                </Section>
              </Grid>

              <Divider />

              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                <Text type="eyebrow">OTHER MATERIALS & EXTRA HARDWARE</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  label="+ Add Material"
                  isDisabled={inputsDisabled}
                  onClick={addMaterialRow}
                />
              </HStack>

              {materials.length === 0 ? (
                <Text type="supporting">
                  No extra materials added. Use &quot;+ Add Material&quot; to include connectors or
                  other hardware.
                </Text>
              ) : (
                <VStack gap={3}>
                  {materials.map((m) => (
                    <Grid key={m.uid} columns={{ minWidth: 200, max: 2 }} gap={3} align="end">
                      <TextInput
                        label="Material Name"
                        placeholder="e.g. Drop Fiber Cable"
                        value={m.itemName}
                        isDisabled={inputsDisabled}
                        onChange={(v) => updateMaterialRow(m.uid, { itemName: v })}
                      />
                      <Grid columns={{ minWidth: 70, max: 4 }} gap={2} align="end">
                        <TextInput
                          label="Unit"
                          value={m.unit}
                          isDisabled={inputsDisabled}
                          onChange={(v) => updateMaterialRow(m.uid, { unit: v })}
                        />
                        <TextInput
                          label="Qty"
                          inputMode="decimal"
                          value={m.quantity}
                          isDisabled={inputsDisabled}
                          onChange={(v) => updateMaterialRow(m.uid, { quantity: v })}
                        />
                        <TextInput
                          label="Price ($)"
                          inputMode="decimal"
                          value={m.unitPrice}
                          isDisabled={inputsDisabled}
                          onChange={(v) => updateMaterialRow(m.uid, { unitPrice: v })}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          label="Remove"
                          isDisabled={inputsDisabled}
                          onClick={() => removeMaterialRow(m.uid)}
                        />
                      </Grid>
                    </Grid>
                  ))}
                </VStack>
              )}

              <Divider />

              <Section variant="muted" padding={4}>
                <VStack gap={1.5}>
                  <Text type="eyebrow">PROPOSED CHARGES PREVIEW</Text>
                  <MetadataList columns={1}>
                    <MetadataListItem label="Extra Cable Pulling">
                      {proposedPreview.extraMeters > 0
                        ? `${proposedPreview.extraMeters} m × $0.10/m = ${formatUsd(proposedPreview.extraCableFee)}`
                        : '$0.00'}
                    </MetadataListItem>
                    <MetadataListItem label="Equipment + Extra Cable + Materials + Install">
                      {`${formatUsd(proposedPreview.equip)} + ${formatUsd(proposedPreview.extraCableFee)} + ${formatUsd(proposedPreview.otherMatTotal)} + ${formatUsd(proposedPreview.install)} = ${formatUsd(proposedPreview.subtotal)}`}
                    </MetadataListItem>
                    <MetadataListItem label="Government Service Tax (12.24%)">
                      {formatUsd(proposedPreview.tax)}
                    </MetadataListItem>
                    <MetadataListItem label="Estimated Stage 2 Total">
                      <Text weight="bold" hasTabularNumbers>
                        {formatUsd(proposedPreview.total)}
                      </Text>
                    </MetadataListItem>
                  </MetadataList>
                </VStack>
              </Section>
            </VStack>
          </Card>

          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={2}>Site Notes & Attachment</Heading>
              <FormLayout>
                <TextArea
                  label="Site Notes"
                  value={siteNotes}
                  isDisabled={inputsDisabled}
                  onChange={(v) => {
                    markDirty();
                    setSiteNotes(v);
                  }}
                  placeholder="Cable routing, junction box, or site notes..."
                />

                <FileInput
                  label="Attachment (Photo / PDF)"
                  mode="dropzone"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  maxSize={MAX_ATTACHMENT_BYTES}
                  description="Optional. Max 10 MB (PDF, JPG, PNG, WEBP)."
                  value={attachmentFile}
                  isDisabled={inputsDisabled}
                  onChange={(fileOrFiles) => {
                    markDirty();
                    setAttachmentFile(
                      Array.isArray(fileOrFiles) ? (fileOrFiles[0] ?? null) : fileOrFiles,
                    );
                  }}
                  width="100%"
                />
              </FormLayout>

              <Divider />

              <HStack hAlign="end" gap={2} wrap="wrap">
                <Button
                  variant="secondary"
                  label="Cancel"
                  isDisabled={submitting}
                  onClick={() => navigate(RoutePath.TECHNICAL_ASSESSMENTS)}
                />
                <Button
                  variant="primary"
                  label="Submit Survey Report"
                  isLoading={submitting}
                  isDisabled={submitting || !isEditable}
                  onClick={() => void handleSubmit()}
                />
              </HStack>
            </VStack>
          </Card>
        </VStack>
      ) : null}

      <OrderWorkflowDrawer
        orderCode={drawerOpen ? (workflow?.order.code ?? null) : null}
        onClose={() => setDrawerOpen(false)}
      />
    </VStack>
  );
}
