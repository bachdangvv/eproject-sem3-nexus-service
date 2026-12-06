/**
 * Step 4 (Technical): Field Survey Queue (SurveyPending) and structured Survey Report submission
 * with proposed materials, recommended hardware, and optional file attachment archived in CustomerDocuments.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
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
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Section } from '@astryxdesign/core/Section';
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
import { SERVICE_TAX_RATE } from '../../data/tariffs';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getTechnicalEquipment } from '../../services/inventoryApi';
import { getTechnicalWorkflowQueue, submitSurveyReport } from '../../services/orderWorkflowApi';
import type { EquipmentStockView, OrderWorkflowView } from '../../types/nexus';
import { OrderWorkflowDrawer } from '../shared/OrderWorkflowDrawer';
import type { TechnicalSectionProps } from './technicalTypes';

interface MaterialDraft {
  uid: string;
  itemName: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  note: string;
}

type SurveyQueueRow = OrderWorkflowView & Record<string, unknown> & { code: string };

const USD_AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function parseNonNegativeUsd(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !USD_AMOUNT_REGEX.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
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
  const [distanceMeters, setDistanceMeters] = useState('');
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
        getTechnicalWorkflowQueue('survey'),
        getTechnicalEquipment().catch(() => [] as EquipmentStockView[]),
      ]);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setQueue(ordersData);
      setProducts(equipData.filter((p) => p.active));
      onCountChange(ordersData.length);
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load field survey queue.');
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

  const queueRows: SurveyQueueRow[] = useMemo(
    () => queue.map((wf) => ({ ...wf, code: wf.order.code })),
    [queue],
  );
  const pagination = useClientPagination(queueRows, { defaultPageSize: 10 });

  const openSurveyModal = (wf: OrderWorkflowView) => {
    const prevSurvey = wf.surveyReports[wf.surveyReports.length - 1];
    setActiveOrder(wf);
    if (prevSurvey) {
      setDistanceMeters(prevSurvey.distanceMeters != null ? String(prevSurvey.distanceMeters) : '');
      setDistanceOk(prevSurvey.distanceOk);
      setServerAvailable(prevSurvey.serverAvailable);
      setLandlineFeasible(prevSurvey.landlineFeasible ?? true);
      setRecommendedProductId(
        prevSurvey.recommendedProductId ? String(prevSurvey.recommendedProductId) : '',
      );
      setProposedEquipmentFee(String(prevSurvey.proposedEquipmentFee));
      setProposedInstallationFee(String(prevSurvey.proposedInstallationFee));
      setSiteNotes(prevSurvey.siteNotes ?? '');
      setMaterials(
        prevSurvey.materials.map((m) => ({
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
      setRecommendedProductId(wf.requestedProductId ? String(wf.requestedProductId) : '');
      setProposedEquipmentFee('0');
      setProposedInstallationFee('0');
      setSiteNotes('');
      setMaterials([]);
    }
    setAttachmentFile(null);
    setSubmitError(null);
  };

  const activePrevSurvey = activeOrder
    ? activeOrder.surveyReports[activeOrder.surveyReports.length - 1] ?? null
    : null;

  const proposedPreview = useMemo(() => {
    const equip = Math.max(0, Number(proposedEquipmentFee) || 0);
    const install = Math.max(0, Number(proposedInstallationFee) || 0);
    let matTotal = 0;
    for (const m of materials) {
      if (!m.itemName.trim()) continue;
      const q = Math.max(0, Number(m.quantity) || 0);
      const p = Math.max(0, Number(m.unitPrice) || 0);
      matTotal += Math.round(q * p * 100) / 100;
    }
    const subtotal = Math.round((equip + install + matTotal) * 100) / 100;
    const tax = Math.round(subtotal * SERVICE_TAX_RATE * 100) / 100;
    const total = Math.round((subtotal + tax) * 100) / 100;
    return { equip, install, matTotal, subtotal, tax, total };
  }, [materials, proposedEquipmentFee, proposedInstallationFee]);

  const addMaterialRow = () => {
    const uid = `mat-${nextMaterialUidRef.current++}`;
    setMaterials((prev) => [
      ...prev,
      { uid, itemName: '', unit: 'm', quantity: '10', unitPrice: '1.50', note: '' },
    ]);
  };

  const updateMaterialRow = (uid: string, patch: Partial<Omit<MaterialDraft, 'uid'>>) => {
    setMaterials((prev) => prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row)));
  };

  const removeMaterialRow = (uid: string) => {
    setMaterials((prev) => prev.filter((row) => row.uid !== uid));
  };

  const handleSubmit = async () => {
    if (!activeOrder) return;

    let parsedDistance: number | null = null;
    if (distanceMeters.trim()) {
      const dist = Number(distanceMeters.trim());
      if (!Number.isFinite(dist) || dist < 0) {
        setSubmitError('Loop / Cable Distance must be a valid non-negative number.');
        return;
      }
      parsedDistance = dist;
    }

    const equipFee = parseNonNegativeUsd(proposedEquipmentFee);
    if (equipFee === null) {
      setSubmitError('Proposed Equipment Surcharge must be a valid non-negative USD amount (up to 2 decimals).');
      return;
    }
    const installFee = parseNonNegativeUsd(proposedInstallationFee);
    if (installFee === null) {
      setSubmitError('Proposed Installation Fee must be a valid non-negative USD amount (up to 2 decimals).');
      return;
    }

    const cleanedMaterials: Array<{
      itemName: string;
      unit: string;
      quantity: number;
      unitPrice: number;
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
      const unitPrice = parseNonNegativeUsd(m.unitPrice);
      if (unitPrice === null) {
        setSubmitError(`Unit price for material "${itemName}" must be a valid non-negative USD amount (up to 2 decimals).`);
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

    setSubmitting(true);
    setSubmitError(null);
    try {
      const needsLandline =
        activeOrder.order.request.type === 'D' && !activeOrder.order.request.hasNexusLandline;

      await submitSurveyReport(
        activeOrder.order.code,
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

  const columns: TableColumn<SurveyQueueRow>[] = [
    {
      key: 'code',
      header: 'Order',
      width: pixel(215),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        return (
          <VStack gap={1}>
            <CopyableId value={wf.order.code} label="Order Code" />
            <HStack gap={1.5} vAlign="center" wrap="wrap">
              <ServiceTypeToken type={wf.order.request.type} />
              <OrderStatusPill status={wf.order.status} />
              {lastSurvey?.decision === 'RejectedForResurvey' && (
                <Token size="sm" color="red" label="Re-Survey Requested" />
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
      key: 'plan',
      header: 'Plan & Requested Equipment',
      width: proportional(1.5, { minWidth: 210 }),
      renderCell: (wf) => {
        const lastSurvey = wf.surveyReports[wf.surveyReports.length - 1];
        return (
          <VStack gap={0.5}>
            <Text hasTabularNumbers>
              {`${wf.order.request.planName} × ${wf.order.request.connectionCount ?? 1}`}
            </Text>
            <Text type="supporting" hasTabularNumbers>
              {`Equipment: ${wf.requestedProductName || 'None'} · Deposit Confirmed: ${formatUsd(wf.depositCollected)}`}
            </Text>
            {lastSurvey?.reviewNote && (
              <Text type="supporting">{`Tech Lead note: ${lastSurvey.reviewNote}`}</Text>
            )}
          </VStack>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(215),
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
            label="Submit Survey"
            onClick={() => openSurveyModal(wf)}
          />
        </HStack>
      ),
    },
  ];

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
        <Card padding={4}>
          <VStack gap={3}>
            <Table<SurveyQueueRow>
              aria-label="Pending Field Surveys"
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
              label="Field survey queue pagination"
            />
          </VStack>
        </Card>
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
                  {activePrevSurvey?.decision === 'RejectedForResurvey' && activePrevSurvey.reviewNote && (
                    <Banner
                      status="warning"
                      container="card"
                      collapsible={false}
                      title="Re-survey requested by Tech Lead"
                      description={activePrevSurvey.reviewNote}
                    />
                  )}

                  <FormLayout>
                    <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                      <TextInput
                        label="Loop / Cable Distance (meters)"
                        placeholder="e.g. 120"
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

                    {materials.map((m) => (
                      <VStack key={m.uid} gap={2}>
                        <Grid columns={{ minWidth: 160, max: 2 }} gap={2} align="end">
                          <TextInput
                            label="Material Name"
                            placeholder="e.g. Drop Fiber Cable"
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
                              label="Price ($)"
                              inputMode="decimal"
                              value={m.unitPrice}
                              onChange={(v) => updateMaterialRow(m.uid, { unitPrice: v })}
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

                    <Section variant="muted" padding={3}>
                      <VStack gap={1.5}>
                        <Text type="eyebrow">PROPOSED CHARGES PREVIEW</Text>
                        <MetadataList columns={1}>
                          <MetadataListItem label="Equipment + Materials + Install">
                            {`${formatUsd(proposedPreview.equip)} + ${formatUsd(proposedPreview.matTotal)} + ${formatUsd(proposedPreview.install)} = ${formatUsd(proposedPreview.subtotal)}`}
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

                    <TextArea
                      label="Site Notes"
                      value={siteNotes}
                      onChange={setSiteNotes}
                      placeholder="Cable routing, junction box, or site notes..."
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
