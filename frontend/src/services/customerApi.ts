/**
 * Customer self-service portal API client (/api/customer/*) covering profile,
 * requests, orders, feedback, connections, online billing payments, plan changes, and queries.
 */
import type {
  BillingView,
  ChangeCustomerPasswordInput,
  ConnectionLifecycleView,
  CreatedFeedbackView,
  CustomerProfileInput,
  CustomerProfileView,
  CustomerQueryView,
  CustomerSelfQueryInput,
  FeedbackInput,
  OrderDetailView,
  OrderView,
  PayPalCaptureView,
  PayPalOrderView,
  PlanChangeRequestInput,
  PlanChangeRequestView,
} from '../types/nexus';
import { apiRequest, normalizeOptionalString } from './apiClient';

export function getProfile(): Promise<CustomerProfileView> {
  return apiRequest<CustomerProfileView>('/customer/profile');
}

export function updateProfile(input: CustomerProfileInput): Promise<CustomerProfileView> {
  return apiRequest<CustomerProfileView>('/customer/profile', {
    method: 'PUT',
    body: JSON.stringify({
      name: input.name.trim(),
      phone: input.phone.trim(),
      address: input.address.trim(),
      cityCode: input.cityCode.trim(),
      email: normalizeOptionalString(input.email),
      contactPerson: normalizeOptionalString(input.contactPerson),
      taxId: normalizeOptionalString(input.taxId),
      customerType: normalizeOptionalString(input.customerType),
    }),
  });
}

export function changeCustomerPassword(input: ChangeCustomerPasswordInput): Promise<void> {
  return apiRequest<void>('/customer/password', {
    method: 'POST',
    body: JSON.stringify({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    }),
  });
}

export function getOrders(): Promise<OrderView[]> {
  return apiRequest<OrderView[]>('/customer/orders');
}

export function getOrderDetail(code: string): Promise<OrderDetailView> {
  return apiRequest<OrderDetailView>(
    `/customer/orders/${encodeURIComponent(code.trim().toUpperCase())}`,
  );
}

export function submitFeedback(
  code: string,
  input: FeedbackInput,
): Promise<CreatedFeedbackView> {
  return apiRequest<CreatedFeedbackView>(
    `/customer/orders/${encodeURIComponent(code.trim().toUpperCase())}/feedback`,
    {
      method: 'POST',
      body: JSON.stringify({
        rating: input.rating,
        comment: input.comment.trim(),
      }),
    },
  );
}

export function getConnections(): Promise<ConnectionLifecycleView[]> {
  return apiRequest<ConnectionLifecycleView[]>('/customer/connections');
}

export function getBilling(): Promise<BillingView[]> {
  return apiRequest<BillingView[]>('/customer/billing');
}

export function createPayPalOrder(
  accountId: string,
  invoiceId?: number | null,
): Promise<PayPalOrderView> {
  const path = `/customer/billing/${encodeURIComponent(accountId.trim().toUpperCase())}/paypal/orders`;
  return apiRequest<PayPalOrderView>(path, {
    method: 'POST',
    body: JSON.stringify(invoiceId != null ? { invoiceId } : {}),
  });
}

export function capturePayPalOrder(
  accountId: string,
  payPalOrderId: string,
  invoiceId?: number | null,
): Promise<PayPalCaptureView> {
  const path = `/customer/billing/${encodeURIComponent(accountId.trim().toUpperCase())}/paypal/capture`;
  return apiRequest<PayPalCaptureView>(path, {
    method: 'POST',
    body: JSON.stringify({
      payPalOrderId: payPalOrderId.trim(),
      invoiceId: invoiceId ?? null,
    }),
  });
}

export function getPlanChanges(): Promise<PlanChangeRequestView[]> {
  return apiRequest<PlanChangeRequestView[]>('/customer/plan-changes');
}

export function createPlanChange(
  input: PlanChangeRequestInput,
): Promise<PlanChangeRequestView> {
  return apiRequest<PlanChangeRequestView>('/customer/plan-changes', {
    method: 'POST',
    body: JSON.stringify({
      connectionId: input.connectionId,
      targetPlanId: input.targetPlanId,
      note: normalizeOptionalString(input.note),
    }),
  });
}

export function getQueries(): Promise<CustomerQueryView[]> {
  return apiRequest<CustomerQueryView[]>('/customer/queries');
}

export function createQuery(input: CustomerSelfQueryInput): Promise<CustomerQueryView> {
  return apiRequest<CustomerQueryView>('/customer/queries', {
    method: 'POST',
    body: JSON.stringify({
      subject: input.subject.trim(),
      category: input.category,
      question: input.question.trim(),
    }),
  });
}
