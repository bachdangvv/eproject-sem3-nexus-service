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
  FREE_CABLE_ALLOWANCE_METERS,
  SERVICE_TAX_RATE,
  computeBillableExtraCableMeters,
  computeExtraCableFee,
} from '../../data/tariffs';
import { RoutePath, useRouter } from '../../router/router';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import { getOrderWorkflow, submitSurveyReport } from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';

const USD_AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function parseNonNegativeNumber(raw: string): number | null {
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
  const [siteNotes, setSiteNotes] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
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
      const hasLockedRouter = wf.requestedProductId != null;
      const candidateProductId = hasLockedRouter
        ? wf.requestedProductId
        : prevSurvey
          ? prevSurvey.recommendedProductId
          : null;
      const candidateProductName = hasLockedRouter
        ? wf.requestedProductName
        : prevSurvey
          ? prevSurvey.recommendedProductName
          : null;

      let resolvedProductId = '';
      let nextEquipmentWarning: string | null = null;
      if (hasLockedRouter) {
        resolvedProductId = String(wf.requestedProductId);
      } else if (equipmentLoadFailed) {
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
        const isExtraCableRow = (m: (typeof prevSurvey.materials)[number]) =>
          m.itemName === EXTRA_CABLE_ITEM_NAME &&
          m.unit.toLowerCase() === 'm' &&
          Math.abs(m.unitPrice - EXTRA_CABLE_RATE_PER_METER_USD) < 0.0001;

        const extraCableItem = prevSurvey.materials.find(isExtraCableRow);
        const initialDistance =
          prevSurvey.distanceMeters != null
            ? String(prevSurvey.distanceMeters)
            : extraCableItem
              ? String(FREE_CABLE_ALLOWANCE_METERS + extraCableItem.quantity)
              : '';

        setDistanceMeters(initialDistance);
        setDistanceOk(prevSurvey.distanceOk);
        setServerAvailable(prevSurvey.serverAvailable);
        setLandlineFeasible(prevSurvey.landlineFeasible ?? true);
        setRecommendedProductId(resolvedProductId);
        setSiteNotes(prevSurvey.siteNotes ?? '');
      } else {
        setDistanceMeters('');
        setDistanceOk(true);
        setServerAvailable(true);
        setLandlineFeasible(true);
        setRecommendedProductId(resolvedProductId);
        setSiteNotes('');
      }
      setEquipmentWarning(nextEquipmentWarning);
      setAttachmentFile(null);
      setAttachmentError(null);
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
    const totalMeters = Math.max(0, Number(distanceMeters) || 0);
    const extraMeters = computeBillableExtraCableMeters(totalMeters);
    const extraCableFee = computeExtraCableFee(extraMeters);
    const subtotal = extraCableFee;
    const tax = Math.round(subtotal * SERVICE_TAX_RATE * 100) / 100;
    const total = Math.round((subtotal + tax) * 100) / 100;
    return {
      totalMeters,
      extraMeters,
      extraCableFee,
      subtotal,
      tax,
      total,
    };
  }, [distanceMeters]);

  const reportSubmitError = (message: string) => {
    setSubmitError(message);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    if (!workflow || !isEditable || submittingRef.current || submitting) return;

    let parsedDistance: number | null = null;
    if (distanceMeters.trim()) {
      const dist = parseNonNegativeNumber(distanceMeters);
      if (dist === null) {
        reportSubmitError('Loop / Cable Distance must be a valid non-negative number (up to 2 decimals).');
        return;
      }
      parsedDistance = dist;
    }

    const parsedExtraMeters =
      parsedDistance !== null ? computeBillableExtraCableMeters(parsedDistance) : 0;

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
        note: `Over ${FREE_CABLE_ALLOWANCE_METERS} m free allowance`,
      });
    }

    if (!attachmentFile) {
      const msg = 'Please upload a site survey photo or signed PDF report before submitting.';
      setAttachmentError(msg);
      reportSubmitError(msg);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setAttachmentError(null);
    setSubmitError(null);
    try {
      const needsLandline =
        workflow.order.request.type === 'D' && !workflow.order.request.hasNexusLandline;

      const lockedProductId =
        workflow.requestedProductId != null
          ? workflow.requestedProductId
          : recommendedProductId
            ? Number(recommendedProductId)
            : null;

      await submitSurveyReport(
        workflow.order.code,
        {
          distanceMeters: parsedDistance,
          distanceOk,
          serverAvailable,
          landlineFeasible: needsLandline ? landlineFeasible : null,
          recommendedProductId: lockedProductId,
          proposedEquipmentFee: 0,
          proposedInstallationFee: 0,
          siteNotes: siteNotes.trim(),
          materials: cleanedMaterials,
        },
        attachmentFile,
      );
      if (!isMountedRef.current) return;
      dirtyOrderCodeRef.current = null;
      toast({
        body: `Submitted Survey Report for ${workflow.order.code}. Sent to Tech Lead for technical approval.`,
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
                    description={`First ${FREE_CABLE_ALLOWANCE_METERS} m included free. Over ${FREE_CABLE_ALLOWANCE_METERS} m auto-billed at $1.00 / 10m ($0.10/m).`}
                    inputMode="decimal"
                    value={distanceMeters}
                    isDisabled={inputsDisabled}
                    onChange={(v) => {
                      markDirty();
                      setDistanceMeters(v);
                    }}
                  />
                  {workflow.requestedProductId != null ? (
                    <TextInput
                      label="Assigned Router / Equipment"
                      value={workflow.requestedProductName || `Equipment #${workflow.requestedProductId}`}
                      description="Locked from Retail service order — cannot be changed during survey."
                      isDisabled
                      onChange={() => {}}
                    />
                  ) : (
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
                  )}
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
              </FormLayout>
            </VStack>
          </Card>

          <Card padding={5}>
            <VStack gap={4}>
              <Heading level={2}>Extra Cable Charges</Heading>

              <Card variant="muted" padding={3}>
                <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                  <VStack gap={0.5}>
                    <Text type="eyebrow">AUTO-CALCULATED EXTRA CABLE FEE</Text>
                    <Text type="supporting">
                      {`First ${FREE_CABLE_ALLOWANCE_METERS} m of Loop / Cable Distance is free; excess billed at $1.00 / 10m ($0.10/m).`}
                    </Text>
                  </VStack>
                  <Text weight="bold" hasTabularNumbers>
                    {proposedPreview.extraMeters > 0
                      ? `${proposedPreview.totalMeters} m − ${FREE_CABLE_ALLOWANCE_METERS} m free = ${proposedPreview.extraMeters} m × $0.10/m = ${formatUsd(proposedPreview.extraCableFee)}`
                      : `Within ${FREE_CABLE_ALLOWANCE_METERS} m free allowance · $0.00`}
                  </Text>
                </HStack>
              </Card>

              <Card variant="muted" padding={4}>
                <VStack gap={1.5}>
                  <Text type="eyebrow">PROPOSED CHARGES PREVIEW</Text>
                  <MetadataList columns={1}>
                    <MetadataListItem label="Extra Cable Pulling">
                      {proposedPreview.extraMeters > 0
                        ? `${proposedPreview.extraMeters} m × $0.10/m = ${formatUsd(proposedPreview.extraCableFee)}`
                        : '$0.00'}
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
              </Card>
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
                  isRequired
                  description="Required. Max 10 MB (PDF, JPG, PNG, WEBP)."
                  status={attachmentError ? { type: 'error', message: attachmentError } : undefined}
                  value={attachmentFile}
                  isDisabled={inputsDisabled}
                  onChange={(fileOrFiles) => {
                    markDirty();
                    const nextFile = Array.isArray(fileOrFiles) ? (fileOrFiles[0] ?? null) : fileOrFiles;
                    setAttachmentFile(nextFile);
                    if (nextFile) setAttachmentError(null);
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
