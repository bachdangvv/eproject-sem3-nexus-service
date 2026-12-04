/**
 * API client for the 8-step TechLead order provisioning workflow:
 * Stage 1 Deposit -> Billing Confirm -> Technical Survey Report -> Tech Lead Review & Reprice ->
 * Billing Confirm Stage 2 -> Technical Installation Report -> Tech Lead Acceptance & Activation.
 */
import type {
  OrderWorkflowView,
  ReviewInstallationReportInput,
  ReviewSurveyReportInput,
  StagePaymentSubmitInput,
  SubmitInstallationReportInput,
  SubmitSurveyReportInput,
} from '../types/nexus';
import { apiRequest, normalizeOptionalString } from './apiClient';

function encodeCode(code: string): string {
  return encodeURIComponent(code.trim().toUpperCase());
}

function makeOperationId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`.slice(0, 64);
}

/** Fetches complete 8-step workflow details for staff roles. */
export function getOrderWorkflow(code: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/workflow`);
}

/** Fetches owner-scoped 8-step workflow details for Customer Portal. */
export function getCustomerOrderWorkflow(code: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/customer/orders/${encodeCode(code)}/workflow`);
}

/** Lists orders awaiting Billing Stage 1 (deposit) or Stage 2 (post-survey charge) confirmation. */
export function getPendingBillingConfirmations(stage?: 'initial' | 'final', q?: string): Promise<OrderWorkflowView[]> {
  const search = new URLSearchParams();
  if (stage) search.set('stage', stage);
  if (q?.trim()) search.set('q', q.trim());
  const qs = search.toString();
  return apiRequest<OrderWorkflowView[]>(`/billing/workflow-confirmations${qs ? `?${qs}` : ''}`);
}

/** Lists orders assigned to Technical for field survey or installation. */
export function getTechnicalWorkflowQueue(stage?: 'survey' | 'installation', q?: string): Promise<OrderWorkflowView[]> {
  const search = new URLSearchParams();
  if (stage) search.set('stage', stage);
  if (q?.trim()) search.set('q', q.trim());
  const qs = search.toString();
  return apiRequest<OrderWorkflowView[]>(`/technical/workflow-queue${qs ? `?${qs}` : ''}`);
}

/** Lists orders awaiting Tech Lead survey review/repricing or installation activation. */
export function getTechLeadWorkflowQueue(stage?: 'surveys' | 'activations', q?: string): Promise<OrderWorkflowView[]> {
  const search = new URLSearchParams();
  if (stage) search.set('stage', stage);
  if (q?.trim()) search.set('q', q.trim());
  const qs = search.toString();
  return apiRequest<OrderWorkflowView[]>(`/tech-lead/workflow-queue${qs ? `?${qs}` : ''}`);
}

/** Step 2 (Retail): Submits Stage 1 security deposit receipt (or $0 waiver declaration). */
export function submitInitialPayment(code: string, input: StagePaymentSubmitInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/initial-payment`, {
    method: 'POST',
    body: JSON.stringify({
      amount: input.amount,
      operationId: input.operationId || makeOperationId('stage1'),
      method: input.method,
      reference: input.reference.trim(),
      note: normalizeOptionalString(input.note),
    }),
  });
}

/** Step 3 (Billing Approve): Confirms Stage 1 deposit and dispatches to Technical survey. */
export function confirmInitialPayment(code: string, note?: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/initial-payment/confirm`, {
    method: 'POST',
    body: JSON.stringify({ note: normalizeOptionalString(note) }),
  });
}

/** Step 3 (Billing Reject): Rejects Stage 1 deposit receipt and returns order to Retail. */
export function rejectInitialPayment(code: string, reason: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/initial-payment/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

/** Step 4 (Technical): Submits a structured Survey Report with optional file attachment. */
export function submitSurveyReport(
  code: string,
  input: SubmitSurveyReportInput,
  file?: File | null,
): Promise<OrderWorkflowView> {
  if (file) {
    const form = new FormData();
    form.append('payload', JSON.stringify(input));
    form.append('file', file);
    return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/survey-report`, {
      method: 'POST',
      body: form,
      timeoutMs: 30_000,
    });
  }
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/survey-report`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Step 5 (Tech Lead): Reviews Survey Report and locks repriced post-survey charges (+12.24% tax). */
export function reviewSurveyReport(code: string, input: ReviewSurveyReportInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/survey-report/review`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Step 6a (Retail or Billing): Submits Stage 2 payment for approved post-survey charges. */
export function submitFinalPayment(code: string, input: StagePaymentSubmitInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/final-payment`, {
    method: 'POST',
    body: JSON.stringify({
      amount: input.amount,
      operationId: input.operationId || makeOperationId('stage2'),
      method: input.method,
      reference: input.reference.trim(),
      note: normalizeOptionalString(input.note),
    }),
  });
}

/** Step 6b (Billing Approve): Confirms Stage 2 payment (or $0 confirmation) and dispatches Technical to install. */
export function confirmFinalPayment(code: string, note?: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/final-payment/confirm`, {
    method: 'POST',
    body: JSON.stringify({ note: normalizeOptionalString(note) }),
  });
}

/** Step 6b (Billing Reject): Rejects Stage 2 payment receipt. */
export function rejectFinalPayment(code: string, reason: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/final-payment/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

/** Billing refund for confirmed Stage 2 charges after cancellation. */
export function refundFinalPayment(
  code: string,
  input: { amount: number; method: string; reference: string; note: string; operationId?: string },
): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/final-payment/refund`, {
    method: 'POST',
    body: JSON.stringify({
      amount: input.amount,
      operationId: input.operationId || makeOperationId('stage2-ref'),
      method: input.method,
      reference: input.reference.trim(),
      note: input.note.trim(),
    }),
  });
}

/** Step 7 (Technical): Submits a structured Installation Report with optional handover file attachment. */
export function submitInstallationReport(
  code: string,
  input: SubmitInstallationReportInput,
  file?: File | null,
): Promise<OrderWorkflowView> {
  if (file) {
    const form = new FormData();
    form.append('payload', JSON.stringify(input));
    form.append('file', file);
    return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/installation-report`, {
      method: 'POST',
      body: form,
      timeoutMs: 30_000,
    });
  }
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/installation-report`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Step 8 (Tech Lead): Approves Installation Report to Activate Connection (16-char Account ID) or returns for rework. */
export function reviewInstallationReport(
  code: string,
  input: ReviewInstallationReportInput,
): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/orders/${encodeCode(code)}/installation-report/review`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
