import { useEffect, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, formatUsd, OrderStatusPill, ServiceTypeToken } from './StatusViews';
import {
  getInstallationEvidenceUrl,
  getSurveyEvidenceUrl,
  getWorkflowOrder,
} from '../services/workflowApi';
import { ApiError, CABLE_DISTANCE_TIERS, type OrderWorkflowView } from '../types/nexus';
import './WorkflowReportsDialog.css';

function tierLabel(code?: string | null): string {
  if (!code) return 'None';
  return CABLE_DISTANCE_TIERS.find((t) => t.value === code)?.label ?? code;
}

function formatUtcPrint(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export interface WorkflowReportsDialogProps {
  orderCode: string | null;
  isOpen: boolean;
  onClose: () => void;
}

export function WorkflowReportsDialog({
  orderCode,
  isOpen,
  onClose,
}: WorkflowReportsDialogProps): JSX.Element {
  const [workflow, setWorkflow] = useState<OrderWorkflowView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !orderCode) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);
      return getWorkflowOrder(orderCode)
        .then((data) => {
          if (!cancelled) setWorkflow(data);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof ApiError ? err.message : 'Unable to load workflow reports.');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, orderCode]);

  useEffect(() => {
    if (isOpen && workflow) {
      document.body.classList.add('nexus-printing-workflow-reports');
    } else {
      document.body.classList.remove('nexus-printing-workflow-reports');
    }
    return () => {
      document.body.classList.remove('nexus-printing-workflow-reports');
    };
  }, [isOpen, workflow]);

  const handlePrint = () => {
    window.requestAnimationFrame(() => window.print());
  };

  return (
    <>
      <Dialog
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        purpose="info"
        width={1160}
      >
        <Layout
          header={
            <DialogHeader
              title={orderCode ? `Site Survey & Installation Reports · ${orderCode}` : 'Workflow Reports'}
              subtitle="Both official reports side-by-side: Biên bản Khảo sát & Biên bản Lắp đặt."
              onOpenChange={(open) => {
                if (!open) onClose();
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={3}>
                <ApiErrorBanner title="Report loading failed" error={error} onDismiss={() => setError(null)} />

                {loading && (
                  <Center padding={6}>
                    <Spinner size="lg" label="Loading reports..." />
                  </Center>
                )}

                {!loading && workflow && (
                  <VStack gap={3}>
                    <Card padding={3} variant="muted">
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Code>{workflow.code}</Code>
                          <ServiceTypeToken type={workflow.serviceType} />
                          <OrderStatusPill status={workflow.status} />
                          <Text weight="semibold">{workflow.customerName}</Text>
                          <Text type="supporting">
                            ({workflow.customerCode}) · {workflow.address} (City {workflow.cityCode}) · {workflow.planName} × {workflow.connectionCount}
                          </Text>
                        </HStack>
                        <HStack gap={2} vAlign="center">
                          <Text type="supporting">
                            Upfront: {formatUsd(workflow.upfrontTotalAmount)} {workflow.upfrontPaid ? '(Paid)' : '(Unpaid)'}
                          </Text>
                          {workflow.accountId && <Code>{workflow.accountId}</Code>}
                        </HStack>
                      </HStack>
                    </Card>

                    <div className="nexus-reports-grid">
                      {/* 1. Biên bản Khảo sát */}
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center">
                          <Heading level={4}>1. Biên bản Khảo sát (Site Survey)</Heading>
                          {workflow.survey ? (
                            <Token size="sm" color="blue" label={workflow.survey.reportCode} />
                          ) : (
                            <Token size="sm" color="gray" label="Not submitted" />
                          )}
                        </HStack>

                        {workflow.survey ? (
                          <Card padding={3}>
                            <VStack gap={2}>
                              <MetadataList columns={2}>
                                <MetadataListItem label="Surveyed By">{workflow.survey.surveyedBy}</MetadataListItem>
                                <MetadataListItem label="Surveyed At">
                                  <Timestamp value={workflow.survey.surveyedAt} format="date_time" />
                                </MetadataListItem>
                                <MetadataListItem label="Site Suitable">
                                  {workflow.survey.isSiteSuitable ? 'Yes — Suitable' : 'No — Unsuitable'}
                                </MetadataListItem>
                                <MetadataListItem label="Extra Cable">
                                  {workflow.survey.needsExtraCable
                                    ? `${tierLabel(workflow.survey.cableDistanceTier)} (${workflow.survey.estimatedCableMeters}m)`
                                    : 'No extra cable'}
                                </MetadataListItem>
                                <MetadataListItem label="Tech-Lead Review">
                                  {workflow.survey.reviewStatus}
                                  {workflow.survey.reviewedBy ? ` · ${workflow.survey.reviewedBy}` : ''}
                                </MetadataListItem>
                                <MetadataListItem label="Confirmed Surcharge">
                                  {formatUsd(workflow.survey.surchargeTotalAmount)}
                                  {workflow.surchargeTotalAmount > 0
                                    ? workflow.surchargePaid
                                      ? ' · Paid'
                                      : ' · Awaiting Billing'
                                    : ' · None'}
                                </MetadataListItem>
                                <MetadataListItem label="Allocated Equipment">
                                  {workflow.survey.allocatedProductName
                                    ? `${workflow.survey.allocatedProductName}${workflow.survey.allocatedSerialNumber ? ` (${workflow.survey.allocatedSerialNumber})` : ''}`
                                    : 'None allocated'}
                                </MetadataListItem>
                                <MetadataListItem label="Review Notes">
                                  {workflow.survey.reviewNotes || '—'}
                                </MetadataListItem>
                              </MetadataList>
                              <Text type="supporting">Survey Notes: {workflow.survey.surveyNotes}</Text>
                              {workflow.survey.hasEvidenceImage && (
                                <VStack gap={1}>
                                  <Text weight="semibold">
                                    Evidence Photo ({workflow.survey.evidenceFileName || 'survey'}) — click to open full size
                                  </Text>
                                  <a
                                    href={getSurveyEvidenceUrl(workflow.code)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    <img
                                      className="nexus-report-thumb"
                                      src={getSurveyEvidenceUrl(workflow.code)}
                                      alt={`Site survey evidence for ${workflow.code}`}
                                    />
                                  </a>
                                </VStack>
                              )}
                            </VStack>
                          </Card>
                        ) : (
                          <Banner
                            status="info"
                            container="section"
                            collapsible={false}
                            title="Site survey pending"
                            description="Technical has not submitted a site survey report for this order yet."
                          />
                        )}
                      </VStack>

                      {/* 2. Biên bản Lắp đặt */}
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center">
                          <Heading level={4}>2. Biên bản Lắp đặt (Installation)</Heading>
                          {workflow.installation ? (
                            <Token size="sm" color="green" label={workflow.installation.reportCode} />
                          ) : (
                            <Token size="sm" color="gray" label="Not completed" />
                          )}
                        </HStack>

                        {workflow.installation ? (
                          <Card padding={3}>
                            <VStack gap={2}>
                              <MetadataList columns={2}>
                                <MetadataListItem label="Installed By">{workflow.installation.installedBy}</MetadataListItem>
                                <MetadataListItem label="Installed At">
                                  <Timestamp value={workflow.installation.installedAt} format="date_time" />
                                </MetadataListItem>
                                <MetadataListItem label="Actual Cable Pulled">
                                  {workflow.installation.actualCableMeters} m
                                </MetadataListItem>
                                <MetadataListItem label="Signal / Line Test">
                                  {workflow.installation.signalTestResult}
                                </MetadataListItem>
                                <MetadataListItem label="Installed Hardware">
                                  {workflow.installation.allocatedProductName
                                    ? `${workflow.installation.allocatedProductName}${workflow.installation.allocatedSerialNumber ? ` (${workflow.installation.allocatedSerialNumber})` : ''}`
                                    : 'Customer-provided / None'}
                                </MetadataListItem>
                                <MetadataListItem label="Handover Recipient">
                                  {workflow.installation.customerHandoverName}
                                </MetadataListItem>
                              </MetadataList>
                              {workflow.installation.installationNotes && (
                                <Text type="supporting">
                                  Installation Notes: {workflow.installation.installationNotes}
                                </Text>
                              )}
                              {workflow.installation.hasEvidenceImage && (
                                <VStack gap={1}>
                                  <Text weight="semibold">
                                    Evidence Photo ({workflow.installation.evidenceFileName || 'install'}) — click to open full size
                                  </Text>
                                  <a
                                    href={getInstallationEvidenceUrl(workflow.code)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    <img
                                      className="nexus-report-thumb"
                                      src={getInstallationEvidenceUrl(workflow.code)}
                                      alt={`Installation evidence for ${workflow.code}`}
                                    />
                                  </a>
                                </VStack>
                              )}
                            </VStack>
                          </Card>
                        ) : (
                          <Banner
                            status="info"
                            container="section"
                            collapsible={false}
                            title="Installation pending"
                            description="Installation handover report will appear after Technical completes physical installation."
                          />
                        )}
                      </VStack>
                    </div>
                  </VStack>
                )}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button variant="secondary" label="Close" onClick={onClose} />
                <Button
                  variant="primary"
                  label="Print Both Reports"
                  isDisabled={loading || !workflow}
                  onClick={handlePrint}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      {isOpen && workflow &&
        createPortal(
          <div className="nexus-workflow-print-root" aria-hidden="true">
            {/* Sheet 1: Site Survey Report */}
            <section className="nexus-print-sheet">
              <header className="nexus-print-header">
                <div>
                  <div className="nexus-print-org">Nexus Service Marketing System — Technical Operations</div>
                  <h1 className="nexus-print-title">1. BIÊN BẢN KHẢO SÁT HIỆN TRƯỜNG (SITE SURVEY REPORT)</h1>
                </div>
                <div className="nexus-print-badge">
                  {workflow.survey ? workflow.survey.reportCode : `SRV-PENDING · ${workflow.code}`}
                </div>
              </header>

              <div className="nexus-print-grid">
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Order ID & Plan</div>
                  <div className="nexus-print-value">
                    {workflow.code} · {workflow.planName} ({workflow.connectionCount} line)
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Customer</div>
                  <div className="nexus-print-value">
                    {workflow.customerName} ({workflow.customerCode}) · {workflow.customerPhone}
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Installation Address</div>
                  <div className="nexus-print-value">
                    {workflow.address} (City {workflow.cityCode})
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Upfront Order Settlement</div>
                  <div className="nexus-print-value">
                    {formatUsd(workflow.upfrontTotalAmount)} ({workflow.upfrontPaid ? 'Paid' : 'Unpaid'})
                  </div>
                </div>

                {workflow.survey && (
                  <>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Surveyed By / At</div>
                      <div className="nexus-print-value">
                        {workflow.survey.surveyedBy} · {formatUtcPrint(workflow.survey.surveyedAt)}
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Site Feasibility & Suitability</div>
                      <div className="nexus-print-value">
                        {workflow.survey.isSiteSuitable ? 'Suitable for Installation' : 'Unsuitable'} (Distance OK:{' '}
                        {workflow.survey.distanceOk ? 'Yes' : 'No'}, Server Avail:{' '}
                        {workflow.survey.serverAvailable ? 'Yes' : 'No'})
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Extra Cable Distance Tier</div>
                      <div className="nexus-print-value">
                        {workflow.survey.needsExtraCable
                          ? `${tierLabel(workflow.survey.cableDistanceTier)} (${workflow.survey.estimatedCableMeters} m)`
                          : 'None required'}
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Tech-Lead Confirmation & Surcharge</div>
                      <div className="nexus-print-value">
                        {workflow.survey.reviewStatus} · {formatUsd(workflow.survey.surchargeTotalAmount)} incl. tax (
                        {workflow.surchargeTotalAmount > 0 ? (workflow.surchargePaid ? 'Paid' : 'Awaiting Billing') : 'None'})
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Allocated Hardware Equipment</div>
                      <div className="nexus-print-value">
                        {workflow.survey.allocatedProductName
                          ? `${workflow.survey.allocatedProductName}${workflow.survey.allocatedSerialNumber ? ` (SN: ${workflow.survey.allocatedSerialNumber})` : ''}`
                          : 'None allocated'}
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Reviewed By / At</div>
                      <div className="nexus-print-value">
                        {workflow.survey.reviewedBy || '—'} · {formatUtcPrint(workflow.survey.reviewedAt)}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {workflow.survey ? (
                <>
                  <div className="nexus-print-notes">
                    <div className="nexus-print-label">Technical Survey & Tech-Lead Review Notes</div>
                    <div>Survey: {workflow.survey.surveyNotes}</div>
                    {workflow.survey.reviewNotes && <div>Tech-Lead: {workflow.survey.reviewNotes}</div>}
                  </div>
                  {workflow.survey.hasEvidenceImage && (
                    <div className="nexus-print-photo-wrap">
                      <div className="nexus-print-label">
                        Survey Site Photo ({workflow.survey.evidenceFileName || 'evidence'})
                      </div>
                      <img
                        className="nexus-print-photo"
                        src={getSurveyEvidenceUrl(workflow.code)}
                        alt={`Printed survey photo for ${workflow.code}`}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="nexus-print-notes">Site survey has not been submitted yet.</div>
              )}

              <footer className="nexus-print-signatures">
                <div className="nexus-print-sign-box">
                  <div className="nexus-print-label">Surveying Technician</div>
                  <div className="nexus-print-sign-name">{workflow.survey?.surveyedBy || '________________________'}</div>
                </div>
                <div className="nexus-print-sign-box">
                  <div className="nexus-print-label">Tech-Lead Reviewer</div>
                  <div className="nexus-print-sign-name">{workflow.survey?.reviewedBy || '________________________'}</div>
                </div>
              </footer>
            </section>

            {/* Sheet 2: Installation & Handover Report */}
            <section className="nexus-print-sheet">
              <header className="nexus-print-header">
                <div>
                  <div className="nexus-print-org">Nexus Service Marketing System — Field Installation & Activation</div>
                  <h1 className="nexus-print-title">2. BIÊN BẢN LẮP ĐẶT & BÀN GIAO (INSTALLATION REPORT)</h1>
                </div>
                <div className="nexus-print-badge">
                  {workflow.installation ? workflow.installation.reportCode : `INS-PENDING · ${workflow.code}`}
                </div>
              </header>

              <div className="nexus-print-grid">
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Order ID & Subscriber Account ID</div>
                  <div className="nexus-print-value">
                    {workflow.code} · {workflow.accountId || 'Pending Activation'}
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Customer & Site</div>
                  <div className="nexus-print-value">
                    {workflow.customerName} ({workflow.customerCode}) · {workflow.address}
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Service Plan</div>
                  <div className="nexus-print-value">
                    {workflow.planName} × {workflow.connectionCount} line(s)
                  </div>
                </div>
                <div className="nexus-print-field">
                  <div className="nexus-print-label">Post-Survey Surcharge Status</div>
                  <div className="nexus-print-value">
                    {workflow.surchargeTotalAmount > 0
                      ? `${formatUsd(workflow.surchargeTotalAmount)} (${workflow.surchargePaid ? `Paid via ${workflow.surchargePaymentMethod || 'Cash'}` : 'Unpaid'})`
                      : 'No surcharge required ($0.00)'}
                  </div>
                </div>

                {workflow.installation && (
                  <>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Installed By / At</div>
                      <div className="nexus-print-value">
                        {workflow.installation.installedBy} · {formatUtcPrint(workflow.installation.installedAt)}
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Actual Cable Pulled</div>
                      <div className="nexus-print-value">{workflow.installation.actualCableMeters} meters</div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Signal / Line Quality Test</div>
                      <div className="nexus-print-value">{workflow.installation.signalTestResult}</div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Installed Hardware & Serial</div>
                      <div className="nexus-print-value">
                        {workflow.installation.allocatedProductName
                          ? `${workflow.installation.allocatedProductName}${workflow.installation.allocatedSerialNumber ? ` (SN: ${workflow.installation.allocatedSerialNumber})` : ''}`
                          : 'Customer-provided / None'}
                      </div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Customer Handover Recipient</div>
                      <div className="nexus-print-value">{workflow.installation.customerHandoverName}</div>
                    </div>
                    <div className="nexus-print-field">
                      <div className="nexus-print-label">Activation Timestamp</div>
                      <div className="nexus-print-value">{formatUtcPrint(workflow.activatedAt)}</div>
                    </div>
                  </>
                )}
              </div>

              {workflow.installation ? (
                <>
                  {workflow.installation.installationNotes && (
                    <div className="nexus-print-notes">
                      <div className="nexus-print-label">Installation Handover Notes</div>
                      <div>{workflow.installation.installationNotes}</div>
                    </div>
                  )}
                  {workflow.installation.hasEvidenceImage && (
                    <div className="nexus-print-photo-wrap">
                      <div className="nexus-print-label">
                        Installation Evidence Photo ({workflow.installation.evidenceFileName || 'evidence'})
                      </div>
                      <img
                        className="nexus-print-photo"
                        src={getInstallationEvidenceUrl(workflow.code)}
                        alt={`Printed installation photo for ${workflow.code}`}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="nexus-print-notes">Physical installation has not been completed yet.</div>
              )}

              <footer className="nexus-print-signatures">
                <div className="nexus-print-sign-box">
                  <div className="nexus-print-label">Installing Technician</div>
                  <div className="nexus-print-sign-name">
                    {workflow.installation?.installedBy || '________________________'}
                  </div>
                </div>
                <div className="nexus-print-sign-box">
                  <div className="nexus-print-label">Customer Handover Confirmation</div>
                  <div className="nexus-print-sign-name">
                    {workflow.installation?.customerHandoverName || '________________________'}
                  </div>
                </div>
              </footer>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
