/**
 * Generates clean, printable HTML reports (Survey Report & Installation/Handover Report)
 * in a new browser window ready for window.print() / Save as PDF.
 */
import type {
  InstallationReportView,
  OrderWorkflowView,
  SurveyReportView,
} from '../types/nexus';

function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value: number): string {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(rounded);
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp)$/i;
const PARENTHETICAL_PRICE_REGEX = /\s*\([^)]*\$[^)]*\)/g;
const INLINE_PRICE_SEGMENT_REGEX = /\s*(?:[·•,;|-]\s*)?\$[\d,.]+(?:\s*\/\s*[a-zA-Z0-9]+)?/g;

export interface PrintWorkflowReportOptions {
  hidePricing?: boolean;
  hideAttachments?: boolean;
}

/** Removes currency/rate segments from material notes when rendering price-free technical views. */
export function stripPricingFromNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const cleaned = note
    .replace(PARENTHETICAL_PRICE_REGEX, '')
    .replace(INLINE_PRICE_SEGMENT_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s·•,;-]+$/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function buildAttachmentSectionHtml(
  heading: string,
  documentId: number | null,
  fileName: string | null,
): string {
  if (!documentId) {
    return `<h2>${escapeHtml(heading)}</h2>
    <p style="font-size:13px;color:#71717a;">No site photo or attachment uploaded.</p>`;
  }

  const relativePath = `/api/documents/${documentId}/download?inline=true`;
  const resolvedUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? new URL(relativePath, window.location.origin).href
      : relativePath;
  const displayName = fileName || `Document #${documentId}`;

  if (fileName && IMAGE_EXT_REGEX.test(fileName)) {
    return `<h2>${escapeHtml(heading)}</h2>
    <div class="attachment-box">
      <div class="attachment-caption">${escapeHtml(displayName)}</div>
      <img src="${escapeHtml(resolvedUrl)}" alt="${escapeHtml(displayName)}" class="attachment-img" />
    </div>`;
  }

  return `<h2>${escapeHtml(heading)}</h2>
    <p style="font-size:13px;">Archived document: <a href="${escapeHtml(resolvedUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(displayName)}</a></p>`;
}

function openPrintWindow(title: string, bodyHtml: string): boolean {
  const win = window.open('', '_blank', 'width=900,height=720');
  if (!win) return false;
  win.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111; margin: 32px; line-height: 1.5; }
    h1 { font-size: 20px; margin: 0 0 4px 0; letter-spacing: -0.02em; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.04em; color: #444; margin: 22px 0 8px 0; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; font-size: 13px; margin: 12px 0; }
    .meta div b { display: inline-block; min-width: 145px; color: #555; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
    th, td { border: 1px solid #d4d4d8; padding: 6px 8px; text-align: left; }
    th { background: #f4f4f5; font-weight: 600; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 48px; text-align: center; font-size: 13px; }
    .sig-line { margin-top: 52px; border-top: 1px solid #71717a; padding-top: 6px; font-weight: 600; }
    .badge { display: inline-block; padding: 2px 8px; border: 1px solid #111; border-radius: 4px; font-size: 12px; font-weight: 600; }
    .attachment-box { margin-top: 8px; page-break-inside: avoid; }
    .attachment-caption { font-size: 12px; color: #52525b; margin-bottom: 6px; }
    .attachment-img { max-width: 100%; max-height: 420px; object-fit: contain; border: 1px solid #d4d4d8; border-radius: 6px; display: block; }
    @media print { .no-print { display: none; } body { margin: 12mm; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 16px; text-align: right;">
    <button onclick="window.print()" style="padding: 8px 16px; background: #111; color: #fff; border: 0; border-radius: 6px; cursor: pointer;">Print / Save as PDF</button>
  </div>
  ${bodyHtml}
</body>
</html>`);
  win.document.close();
  return true;
}

/** Opens a formatted print window for a Field Survey Report. Returns false if blocked by a popup blocker. */
export function printSurveyReport(
  workflow: OrderWorkflowView,
  report: SurveyReportView,
  options?: PrintWorkflowReportOptions,
): boolean {
  const { order } = workflow;
  const hidePricing = options?.hidePricing === true;
  const hideAttachments = options?.hideAttachments === true;
  const materialRows =
    report.materials.length > 0
      ? report.materials
          .map((m, i) =>
            hidePricing
              ? `<tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(m.itemName)}</td>
              <td>${escapeHtml(m.unit)}</td>
              <td class="num">${report.decision === 'Approved' ? m.approvedQuantity : m.quantity}</td>
            </tr>`
              : `<tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(m.itemName)}</td>
              <td>${escapeHtml(m.unit)}</td>
              <td class="num">${m.quantity}</td>
              <td class="num">${formatMoney(m.unitPrice)}</td>
              <td class="num">${m.approvedQuantity}</td>
              <td class="num">${formatMoney(m.approvedUnitPrice)}</td>
              <td class="num">${formatMoney(m.approvedQuantity * m.approvedUnitPrice)}</td>
            </tr>`,
          )
          .join('')
      : hidePricing
        ? '<tr><td colspan="4" style="text-align:center;color:#71717a;">No additional materials proposed.</td></tr>'
        : '<tr><td colspan="8" style="text-align:center;color:#71717a;">No additional materials proposed.</td></tr>';

  const materialsSectionHtml = hidePricing
    ? `<h2>2. Proposed Materials</h2>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Material / Item</th><th>Unit</th><th class="num">Qty</th>
        </tr>
      </thead>
      <tbody>${materialRows}</tbody>
    </table>`
    : `<h2>2. Materials & Additional Cost Breakdown</h2>
    <table>
      <thead>
        <tr>
          <th>#</th><th>Material / Item</th><th>Unit</th>
          <th class="num">Proposed Qty</th><th class="num">Proposed Price</th>
          <th class="num">Approved Qty</th><th class="num">Approved Price</th><th class="num">Approved Line</th>
        </tr>
      </thead>
      <tbody>${materialRows}</tbody>
    </table>
    <div class="meta" style="margin-top:14px;">
      <div><b>Approved Equipment Fee:</b> ${formatMoney(report.approvedEquipmentFee)}</div>
      <div><b>Approved Material Fee:</b> ${formatMoney(report.approvedMaterialFee)}</div>
      <div><b>Approved Installation Fee:</b> ${formatMoney(report.approvedInstallationFee)}</div>
      <div><b>Subtotal:</b> ${formatMoney(report.approvedSubtotal)}</div>
      <div><b>Service Tax (12.24%):</b> ${formatMoney(report.taxAmount)}</div>
      <div><b>Total Stage 2 Charge:</b> <strong>${formatMoney(report.approvedAdditionalTotal)}</strong></div>
    </div>`;

  return openPrintWindow(
    `Survey Report v${report.version} - ${order.code}`,
    `<h1>NEXUS COMMUNICATION SYSTEM — FIELD SURVEY REPORT</h1>
    <div style="font-size:13px;color:#555;">Technical Site Survey · Version #${report.version} · <span class="badge">${escapeHtml(report.decision)}</span></div>
    <div class="meta">
      <div><b>Order Code:</b> ${escapeHtml(order.code)}</div>
      <div><b>Customer:</b> ${escapeHtml(order.request.customerName)}</div>
      <div><b>Service Plan:</b> ${escapeHtml(order.request.planName)} (${escapeHtml(order.request.type)})</div>
      <div><b>Lines / City:</b> ${order.request.connectionCount ?? 1} line(s) · City ${escapeHtml(order.request.cityCode)}</div>
      <div><b>Address:</b> ${escapeHtml(order.request.address)}</div>
      <div><b>Surveyed By:</b> ${escapeHtml(report.surveyedBy)} (${escapeHtml(formatDate(report.surveyedAt))})</div>
    </div>
    <h2>1. Technical Feasibility Findings</h2>
    <div class="meta">
      <div><b>Cable Distance:</b> ${report.distanceMeters != null ? `${report.distanceMeters} m` : '—'}</div>
      <div><b>Distance OK:</b> ${report.distanceOk ? 'PASS' : 'FAIL'}</div>
      <div><b>Server Port Available:</b> ${report.serverAvailable ? 'PASS' : 'FAIL'}</div>
      <div><b>Landline Feasible:</b> ${report.landlineFeasible === null ? 'N/A' : report.landlineFeasible ? 'PASS' : 'FAIL'}</div>
      <div><b>Recommended Equipment:</b> ${escapeHtml(report.recommendedProductName || 'None')}</div>
      <div><b>Site Notes:</b> ${escapeHtml(report.siteNotes || '—')}</div>
    </div>
    ${materialsSectionHtml}
    ${hideAttachments ? '' : buildAttachmentSectionHtml('3. Site Photo / Evidence', report.attachmentDocumentId, report.attachmentFileName)}
    ${report.reviewNote ? `<p style="font-size:13px;"><b>Tech Lead Review Note:</b> ${escapeHtml(report.reviewNote)}</p>` : ''}
    <div class="signatures">
      <div>Survey Technician<div class="sig-line">${escapeHtml(report.surveyedBy)}</div></div>
      <div>Tech Lead Reviewer<div class="sig-line">${escapeHtml(report.reviewedBy || 'Pending Review')}</div></div>
      <div>Customer Acknowledgement<div class="sig-line">${escapeHtml(order.request.customerName)}</div></div>
    </div>`,
  );
}

/** Opens a formatted print window for an Installation & Handover Report. Returns false if blocked by a popup blocker. */
export function printInstallationReport(
  workflow: OrderWorkflowView,
  report: InstallationReportView,
  options?: PrintWorkflowReportOptions,
): boolean {
  const { order } = workflow;
  const hidePricing = options?.hidePricing === true;
  const hideAttachments = options?.hideAttachments === true;
  const materialRows =
    report.materials.length > 0
      ? report.materials
          .map((m, i) => {
            const displayNote = hidePricing ? stripPricingFromNote(m.note) : m.note;
            return `<tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(m.itemName)}</td>
              <td>${escapeHtml(m.unit)}</td>
              <td class="num">${m.quantity}</td>
              <td>${escapeHtml(displayNote || '—')}</td>
            </tr>`;
          })
          .join('')
      : '<tr><td colspan="5" style="text-align:center;color:#71717a;">No extra materials recorded.</td></tr>';

  return openPrintWindow(
    `Installation Report v${report.version} - ${order.code}`,
    `<h1>NEXUS COMMUNICATION SYSTEM — INSTALLATION & HANDOVER REPORT</h1>
    <div style="font-size:13px;color:#555;">Installation & Equipment Handover · Version #${report.version} · <span class="badge">${escapeHtml(report.decision)}</span></div>
    <div class="meta">
      <div><b>Order Code:</b> ${escapeHtml(order.code)}</div>
      <div><b>Account ID:</b> ${escapeHtml(order.accountId || 'Pending Tech Lead Activation')}</div>
      <div><b>Customer:</b> ${escapeHtml(order.request.customerName)}</div>
      <div><b>Service Plan:</b> ${escapeHtml(order.request.planName)} (${escapeHtml(order.request.type)})</div>
      <div><b>Address:</b> ${escapeHtml(order.request.address)} (City ${escapeHtml(order.request.cityCode)})</div>
      <div><b>Installed By:</b> ${escapeHtml(report.installedBy)} (${escapeHtml(formatDate(report.installedAt))})</div>
    </div>
    <h2>1. Equipment & Line Acceptance Test</h2>
    <div class="meta">
      <div><b>Installed Equipment:</b> ${escapeHtml(report.assignedProductName || 'None')}</div>
      <div><b>Quantity:</b> ${report.equipmentQuantity}</div>
      <div><b>Serial Number:</b> ${escapeHtml(report.serialNumber || '—')}</div>
      <div><b>Port / Line Code:</b> ${escapeHtml(report.portOrLineCode || '—')}</div>
      <div><b>Signal Test:</b> ${report.signalTestPassed ? 'PASSED' : 'FAILED'}</div>
      <div><b>Measured Speed:</b> ${report.measuredSpeedKbps != null ? `${report.measuredSpeedKbps} Kbps` : '—'}</div>
      <div><b>Signal Notes:</b> ${escapeHtml(report.signalNote || '—')}</div>
      <div><b>Handover Notes:</b> ${escapeHtml(report.handoverNote || '—')}</div>
    </div>
    <h2>2. Materials Provided to Customer</h2>
    <table>
      <thead><tr><th>#</th><th>Material / Item</th><th>Unit</th><th class="num">Qty</th><th>Note</th></tr></thead>
      <tbody>${materialRows}</tbody>
    </table>
    <div class="meta" style="margin-top:14px;">
      <div><b>Customer Representative:</b> ${escapeHtml(report.customerRepresentative)}</div>
      <div><b>Customer Accepted:</b> ${report.customerAccepted ? 'YES' : 'NO'}</div>
    </div>
    ${hideAttachments ? '' : buildAttachmentSectionHtml('3. Handover Photo / Evidence', report.attachmentDocumentId, report.attachmentFileName)}
    ${report.reviewNote ? `<p style="font-size:13px;"><b>Tech Lead Activation Note:</b> ${escapeHtml(report.reviewNote)}</p>` : ''}
    <div class="signatures">
      <div>Installation Technician<div class="sig-line">${escapeHtml(report.installedBy)}</div></div>
      <div>Tech Lead Approver<div class="sig-line">${escapeHtml(report.reviewedBy || 'Pending Activation')}</div></div>
      <div>Customer Representative<div class="sig-line">${escapeHtml(report.customerRepresentative)}</div></div>
    </div>`,
  );
}
