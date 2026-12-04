import type {
  OrderWorkflowView,
  ReviewSurveyInput,
  SurchargePaymentInput,
  UpfrontPaymentInput,
} from '../types/nexus';
import { apiRequest } from './apiClient';

export function getWorkflowOrders(params?: { status?: string; q?: string }): Promise<OrderWorkflowView[]> {
  const search = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') search.set('status', params.status);
  if (params?.q?.trim()) search.set('q', params.q.trim());
  const qs = search.toString();
  return apiRequest<OrderWorkflowView[]>(`/workflow/orders${qs ? `?${qs}` : ''}`);
}

export function getWorkflowOrder(code: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(`/workflow/orders/${encodeURIComponent(code.trim().toUpperCase())}`);
}

export function collectUpfrontPayment(code: string, input: UpfrontPaymentInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/orders/${encodeURIComponent(code.trim().toUpperCase())}/upfront-payment`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function submitSiteSurvey(code: string, formData: FormData): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/technical/orders/${encodeURIComponent(code.trim().toUpperCase())}/survey`,
    {
      method: 'POST',
      body: formData,
      timeoutMs: 30_000,
    },
  );
}

export function reviewSiteSurvey(code: string, input: ReviewSurveyInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/techlead/orders/${encodeURIComponent(code.trim().toUpperCase())}/review-survey`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function getBillingSurcharges(paid?: boolean): Promise<OrderWorkflowView[]> {
  const qs = paid !== undefined ? `?paid=${paid}` : '';
  return apiRequest<OrderWorkflowView[]>(`/billing/surcharges${qs}`);
}

export function collectSurchargePayment(code: string, input: SurchargePaymentInput): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/billing/orders/${encodeURIComponent(code.trim().toUpperCase())}/surcharge-payment`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function submitInstallationReport(code: string, formData: FormData): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/technical/orders/${encodeURIComponent(code.trim().toUpperCase())}/installation`,
    {
      method: 'POST',
      body: formData,
      timeoutMs: 30_000,
    },
  );
}

export function activateInstalledOrder(code: string): Promise<OrderWorkflowView> {
  return apiRequest<OrderWorkflowView>(
    `/techlead/orders/${encodeURIComponent(code.trim().toUpperCase())}/activate`,
    {
      method: 'POST',
    },
  );
}

export function getSurveyEvidenceUrl(code: string): string {
  return `/api/orders/${encodeURIComponent(code.trim().toUpperCase())}/survey/evidence`;
}

export function getInstallationEvidenceUrl(code: string): string {
  return `/api/orders/${encodeURIComponent(code.trim().toUpperCase())}/installation/evidence`;
}
