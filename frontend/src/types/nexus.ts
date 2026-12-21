/**
 * Shared TypeScript domain models, DTO interfaces, and API error definitions
 * for the Nexus Service Marketing System frontend.
 */

export type StaffRole = 'Admin' | 'Retail' | 'Technical' | 'TechLead' | 'Billing';

export type UserRole = StaffRole | 'Customer';

export type ServiceTypeCode = 'D' | 'B' | 'T';

export type PublicServiceType = 'DIAL_UP' | 'BROADBAND' | 'LANDLINE';

export type OrderStatus =
  | 'Pending'
  | 'PendingInitialBilling'
  | 'SurveyPending'
  | 'SurveySubmitted'
  | 'PendingFinalBilling'
  | 'ReadyForInstallation'
  | 'InstallationSubmitted'
  | 'Feasible'
  | 'NotFeasible'
  | 'Connected'
  | 'Cancelled';

export interface DepositTransactionView {
  id: number;
  operationId: string;
  kind: string;
  amount: number;
  method: string;
  reference: string;
  note: string;
  at: string;
  actor?: string | null;
  retailShopId?: number | null;
  sourceInvoiceId?: number | null;
  collectedAfter: number;
  refundedAfter: number;
}

export interface DepositView {
  orderId: string;
  accountId?: string | null;
  customerName: string;
  orderStatus: OrderStatus;
  connectionStatus?: string | null;
  grossAmount: number;
  discountPercent: number;
  requiredAmount: number;
  collectedAmount: number;
  refundedAmount: number;
  balance: number;
  remainingToCollect: number;
  refundableAmount: number;
  origin: string;
  status: string;
  transactions: DepositTransactionView[];
}

export type BillingStatus = 'NotBilled' | 'Unpaid' | 'Paid';

export type CustomerStatus = 'ACTIVE' | 'SUSPENDED';

export interface SessionResponse {
  csrfToken: string | null;
  username: string | null;
  displayName: string | null;
  role: UserRole | null;
  customerId?: number | null;
  customerCode?: string | null;
  backendOffline?: boolean;
}

export interface StaffProfileView {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  retailShopId?: number | null;
  retailShopCode?: string | null;
  retailShopName?: string | null;
  retailShopCityCode?: string | null;
}

export interface CityView {
  code: string;
  name: string;
}

export interface PlanView {
  id: number;
  name: string;
  type: ServiceTypeCode;
  description: string;
  price: number;
  active: boolean;
  localCallRate?: number;
  stdCallRate?: number;
  mobileMsgRate?: number;
  validityMonths: number;
  hoursAllowance?: number | null;
  speedKbps?: number | null;
}

export interface ProductView {
  id: number;
  name: string;
  description: string;
  active: boolean;
  quantityInStock: number;
  replacementPrice: number;
}

export interface EmployeeView {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  active?: boolean;
  retailShopId?: number | null;
  customerId?: number | null;
}

export interface CustomerView {
  id: number;
  code: string;
  name: string;
  phone: string;
  address: string;
  cityCode: string;
  taxId: string | null;
  email: string | null;
  contactPerson: string | null;
  customerType: string | null;
  status: CustomerStatus;
  portalUsername?: string | null;
  portalPasswordChangedByUser?: boolean;
  temporaryPassword?: string | null;
}

export interface CustomerPortalLoginView {
  customerId: number;
  customerCode: string;
  username: string;
  temporaryPassword: string;
}

export interface RequestView {
  id: number;
  customerId: number;
  customerName: string;
  planId: number;
  planName: string;
  type: ServiceTypeCode;
  cityCode: string;
  address: string;
  hasNexusLandline: boolean;
  price: number;
  createdAt: string;
  connectionCount?: number;
  customerPhone?: string | null;
  requestedProductId?: number | null;
  requestedProductName?: string | null;
}

export interface OrderView {
  deposit?: DepositView | null;
  code: string;
  requestId: number;
  status: OrderStatus;
  request: RequestView;
  createdAt: string;
  accountId: string | null;
  activatedAt: string | null;
  assignedProductId?: number | null;
  additionalChargeTotal?: number;
  additionalChargePaid?: number;
  hasPendingStage2Payment?: boolean;
  hasFeedback?: boolean;
}

export interface OrderHistoryView {
  status: OrderStatus;
  at: string;
  actor: string;
  note: string;
  distanceOk: boolean | null;
  serverAvailable: boolean | null;
  landlineFeasible: boolean | null;
}

export interface FeedbackView {
  rating: number;
  comment: string;
  createdAt: string;
}

export interface CreatedFeedbackView {
  id: number;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface OrderDetailView {
  order: OrderView;
  history: OrderHistoryView[];
  feedback: FeedbackView[];
}

export interface InvoiceItemView {
  id: number;
  invoiceNumber: string;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  rentalAmount: number;
  callUsageAmount: number;
  equipmentFee: number;
  subtotal: number;
  discountAmount: number;
  discountPercent: number;
  taxAmount: number;
  depositAmount: number;
  previousDueBalance: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: string;
  createdAt: string;
  paidAt: string | null;
  dueDate?: string | null;
}

export interface PaymentItemView {
  id: number;
  invoiceId: number;
  amount: number;
  paidAt: string;
  paidByUsername: string;
  channel: string;
  note: string | null;
  invoiceNumber: string;
  invoiceStatus: string;
  receiptCode: string;
  paidByDisplayName: string | null;
  retailShopId: number | null;
  retailShopName: string | null;
  method?: string;
  reference?: string | null;
  isReversed?: boolean;
  reversedAt?: string | null;
  reversedByUsername?: string | null;
  reversalReason?: string | null;
}

export interface BillingView {
  accountId: string;
  orderId: string;
  customerName: string;
  planName: string;
  amount: number;
  status: BillingStatus;
  paidAt: string | null;
  invoiceId?: number | null;
  invoiceNumber?: string | null;
  rentalAmount?: number;
  callUsageAmount?: number;
  equipmentFee?: number;
  subtotal?: number;
  discountAmount?: number;
  discountPercent?: number;
  taxAmount?: number;
  depositAmount?: number;
  previousDueBalance?: number;
  totalAmount?: number;
  paidAmount?: number;
  dueAmount?: number;
  connectionCount?: number;
  localMinutes?: number;
  stdMinutes?: number;
  mobileMinutes?: number;
  billingPeriodStart?: string | null;
  billingPeriodEnd?: string | null;
  paidByUsername?: string | null;
  connectionStatus?: ConnectionStatus | string;
  refundStatus?: RefundStatus;
  refundAmount?: number;
  refundedAt?: string | null;
  invoices?: InvoiceItemView[];
  payments?: PaymentItemView[];
  paymentHistoryGaps?: Array<{ invoiceId: number; invoiceNumber: string; recordedPaidAmount: number; recordedPaymentTotal: number }>;
  dueDate?: string | null;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface CityInput {
  code: string;
  name: string;
}

export interface CityUpdateInput {
  name: string;
}

export interface PlanInput {
  name: string;
  type: ServiceTypeCode;
  description?: string | null;
  price: number;
  active: boolean;
  localCallRate?: number;
  stdCallRate?: number;
  mobileMsgRate?: number;
  validityMonths?: number;
  hoursAllowance?: number | null;
  speedKbps?: number | null;
}

export interface ProductInput {
  name: string;
  description?: string | null;
  active: boolean;
  quantityInStock?: number;
  replacementPrice?: number;
}

export interface RetailShopView {
  id: number;
  code: string;
  name: string;
  cityCode: string;
  cityName?: string | null;
  address: string;
  phone: string;
  active: boolean;
}

export interface RetailShopInput {
  code: string;
  name: string;
  cityCode: string;
  address: string;
  phone: string;
  active?: boolean;
}

export interface VendorView {
  id: number;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  active: boolean;
}

export interface VendorInput {
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  active?: boolean;
}

export type PurchaseOrderStatus = 'Ordered' | 'Received' | 'Cancelled';

export interface PurchaseOrderView {
  id: number;
  orderNumber: string;
  vendorId: number;
  vendorName: string;
  productId: number;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  status: PurchaseOrderStatus;
  orderedAt: string;
  receivedAt: string | null;
  note: string | null;
  paidAmount: number;
  paymentStatus: 'Unpaid' | 'Paid';
}

export interface PurchaseOrderInput {
  vendorId: number;
  productId: number;
  quantity: number;
  unitPrice: number;
  note?: string | null;
}

export type VendorPaymentMethod = 'BankTransfer' | 'Cheque' | 'Cash';

export interface VendorPaymentView {
  id: number;
  paymentNumber: string;
  purchaseOrderId: number;
  purchaseOrderNumber: string;
  vendorId: number;
  vendorName: string;
  amount: number;
  paidAt: string;
  method: VendorPaymentMethod;
  reference: string | null;
  note: string | null;
}

export interface VendorPaymentInput {
  purchaseOrderId: number;
  amount: number;
  method: VendorPaymentMethod;
  reference?: string | null;
  note?: string | null;
}

export interface EquipmentStockView {
  id: number;
  name: string;
  description: string;
  active: boolean;
  quantityInStock: number;
  replacementPrice: number;
  pendingAllocations: number;
  allocatedCount: number;
}

export interface EquipmentInventorySummaryView {
  pendingFeasibleOrders: number;
}

export interface EquipmentIncidentView {
  id: number;
  connectionId: number;
  accountId: string;
  customerName?: string | null;
  customerPhone?: string | null;
  productId: number;
  productName: string;
  incidentDate: string;
  description: string;
  replacementFee: number;
  recordedByUsername: string;
  settled: boolean;
}

export interface EquipmentIncidentInput {
  connectionId?: number | null;
  accountId?: string | null;
  productId: number;
  description: string;
  replacementFee?: number;
}

export interface StockMovementView {
  id: number;
  productId: number;
  productName: string;
  movementType: string;
  quantityDelta: number;
  quantityAfter: number;
  referenceType: string;
  referenceId: string;
  serialNumber: string | null;
  note: string | null;
  actorUsername: string | null;
  createdAt: string;
}

export interface EquipmentAssignmentView {
  id: number;
  connectionId: number;
  accountId: string;
  productId: number;
  productName: string;
  serialNumber: string | null;
  quantity: number;
  status: string;
  assignedAt: string;
  assignedByUsername: string | null;
  returnedAt: string | null;
  returnedByUsername: string | null;
  note: string | null;
}

export interface ReturnEquipmentInput {
  restock?: boolean;
  note?: string | null;
}

export interface ReplaceEquipmentInput {
  newProductId: number;
  newSerialNumber?: string | null;
  replacementFee?: number;
  restockOld?: boolean;
  note?: string | null;
}

export interface EmployeeInput {
  username: string;
  displayName: string;
  role: StaffRole;
  password: string;
}

export interface ChangeCustomerPasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface CustomerProfileView extends CustomerView {
  username: string;
  active: boolean;
}

export interface CustomerProfileInput {
  name: string;
  phone: string;
  address: string;
  cityCode: string;
  email?: string | null;
  contactPerson?: string | null;
  taxId?: string | null;
  customerType?: string | null;
}

export interface CustomerPaymentInput {
  operationId?: string;
  invoiceId?: number | null;
  amount?: number | null;
  note?: string | null;
  reference?: string | null;
}

export interface PayPalOrderView {
  payPalOrderId: string;
  approveUrl: string;
  accountId: string;
  invoiceId: number;
  invoiceNumber: string;
  amount: number;
  currency: string;
}

export interface PayPalCaptureView {
  payPalOrderId: string;
  captureId: string;
  payerEmail?: string | null;
  amountPaid: number;
  currency: string;
  billing: BillingView;
}

export interface CustomerSelfQueryInput {
  subject: string;
  category: CustomerQueryCategory;
  question: string;
}

export interface EmployeeUpdateInput {
  displayName: string;
  role: UserRole;
  password?: string | null;
  active?: boolean;
  retailShopId?: number | null;
}

export interface CustomerInput {
  name: string;
  phone: string;
  address: string;
  cityCode: string;
  taxId?: string | null;
  email?: string | null;
  contactPerson?: string | null;
  customerType?: string | null;
  status?: CustomerStatus | null;
  createPortalLogin?: boolean;
}

export interface RequestInput {
  customerId: number;
  planId: number;
  hasNexusLandline: boolean;
  connectionCount?: number;
  requestedProductId?: number | null;
}

export interface CreateInvoiceInput {
  localMinutes?: number;
  stdMinutes?: number;
  mobileMinutes?: number;
  equipmentFee?: number;
  includeDeposit?: boolean;
  periodStart?: string;
  periodEnd?: string;
  dueDate?: string;
}

export interface RecordPaymentInput {
  operationId?: string;
  invoiceId?: number | null;
  amount?: number;
  channel?: string;
  method?: string;
  reference?: string;
  note?: string;
}

export interface FeedbackInput {
  rating: number;
  comment: string;
}

export interface OrderQueryParams {
  code?: string;
  status?: OrderStatus | '';
}

export type ConnectionStatus = 'Active' | 'TemporarilyInactive' | 'PermanentlyInactive';

export type RefundStatus = 'Pending' | 'Refunded' | 'Processed' | 'Forfeited' | 'None' | string;

export interface ConnectionLifecycleView {
  deposit?: DepositView | null;
  id: number;
  accountId: string;
  orderId: number;
  type: ServiceTypeCode;
  cityCode: string;
  status: ConnectionStatus;
  suspendReason: string | null;
  suspendedAt: string | null;
  terminatedAt: string | null;
  refundStatus: RefundStatus | null;
  refundAmount: number | null;
  customerName: string;
  customerPhone: string;
  planName: string;
  activatedAt: string;
  isOverdue?: boolean;
  overdueAmount?: number;
}

export interface SuspendConnectionInput {
  reason: string;
}

export interface TerminateConnectionInput {
  note?: string | null;
}

export type LifecycleRequestAction = 'Suspend' | 'Reactivate' | 'Terminate';
export type LifecycleRequestStatus = 'Pending' | 'Approved' | 'Rejected';

export interface ConnectionLifecycleRequestView {
  id: number;
  connectionId: number;
  accountId: string | null;
  customerName: string;
  customerPhone: string;
  serviceType: ServiceTypeCode | string;
  planName: string;
  currentConnectionStatus: ConnectionStatus | string;
  action: LifecycleRequestAction;
  reason: string | null;
  status: LifecycleRequestStatus;
  requestedAt: string;
  requestedById: number | null;
  requestedByName: string | null;
  requestedByRole: string | null;
  reviewedById: number | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface LifecycleRequestInput {
  connectionId: number;
  action: LifecycleRequestAction;
  reason?: string | null;
}

export interface ReviewLifecycleRequestInput {
  note?: string | null;
}

export interface LifecycleRequestQueryParams {
  status?: string;
  action?: string;
  connectionId?: number;
}

export interface ConnectionQueryParams {
  q?: string;
  code?: string;
  customerName?: string;
  serviceType?: string;
  phone?: string;
  fromDate?: string;
  toDate?: string;
  status?: string;
  cityCode?: string;
  overdueOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface OrderSearchParams {
  code?: string;
  customerName?: string;
  serviceType?: ServiceTypeCode | 'ALL' | string;
  phone?: string;
  fromDate?: string;
  toDate?: string;
  status?: OrderStatus | 'ALL' | string;
}

export interface OrderAdvancedSearchFilters {
  code: string;
  customerName: string;
  serviceType: string;
  fromDate: string;
  toDate: string;
  phone: string;
}

export const DEFAULT_ADVANCED_SEARCH_FILTERS: OrderAdvancedSearchFilters = {
  code: '',
  customerName: '',
  serviceType: 'ALL',
  fromDate: '',
  toDate: '',
  phone: '',
};

export type CustomerDocumentType =
  | 'AddressProof'
  | 'RegistrationForm'
  | 'PaymentReceipt'
  | 'SurveyReport'
  | 'InstallationReport'
  | 'Other';

export interface CustomerDocumentView {
  id: number;
  customerId: number;
  customerName: string;
  documentType: CustomerDocumentType;
  title: string;
  filePathOrUrl: string;
  originalFileName: string | null;
  contentType: string | null;
  fileSizeBytes: number | null;
  hasStoredFile: boolean;
  year: number;
  cityCode: string;
  uploadedAt: string;
  uploadedById: number;
  uploadedByName: string | null;
}

export interface CustomerDocumentInput {
  customerId: number;
  documentType: CustomerDocumentType;
  title: string;
  filePathOrUrl: string;
  year: number;
  cityCode: string;
}

export interface UploadCustomerDocumentInput {
  customerId: number;
  documentType: CustomerDocumentType;
  title: string;
  year: number;
  cityCode: string;
  file: File;
}

export interface DocumentQueryParams {
  year?: number;
  cityCode?: string;
  customerId?: number;
  documentType?: CustomerDocumentType | 'ALL' | string;
}

export type PlanChangeStatus = 'Pending' | 'Approved' | 'Rejected';

export interface PlanChangeRequestView {
  id: number;
  connectionId: number;
  accountId: string | null;
  customerName: string;
  serviceType: ServiceTypeCode | string;
  currentPlanId: number;
  currentPlanName: string;
  currentPlanPrice: number;
  targetPlanId: number;
  targetPlanName: string;
  targetPlanPrice: number;
  requestedAt: string;
  status: PlanChangeStatus;
  note: string | null;
  reviewedById: number | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  requestedById?: number | null;
}

export interface PlanChangeRequestInput {
  connectionId: number;
  targetPlanId: number;
  note?: string | null;
}

export interface RejectPlanChangeInput {
  note?: string | null;
}

export interface PlanChangeQueryParams {
  status?: PlanChangeStatus | 'ALL' | string;
  connectionId?: number;
}

export type CustomerQueryStatus = 'Open' | 'Answered' | 'Closed';

export type CustomerQueryCategory = 'Billing' | 'Technical' | 'Plan' | 'General';

export interface CustomerQueryView {
  id: number;
  customerId: number;
  customerName: string;
  subject: string;
  category: CustomerQueryCategory | string;
  question: string;
  answer: string | null;
  status: CustomerQueryStatus;
  createdAt: string;
  answeredAt: string | null;
  answeredById: number | null;
  answeredByName: string | null;
  isFaq: boolean;
  createdById?: number | null;
  closedAt?: string | null;
  closedById?: number | null;
}

export interface FaqItemView {
  id: number;
  category: CustomerQueryCategory | string;
  subject: string;
  question: string;
  answer: string;
}

export interface CustomerQueryInput {
  customerId: number;
  subject: string;
  category: CustomerQueryCategory;
  question: string;
}

export interface AnswerQueryInput {
  answer: string;
  isFaq: boolean;
}

export interface CustomerQueryParams {
  status?: CustomerQueryStatus | 'ALL' | string;
  category?: CustomerQueryCategory | 'ALL' | string;
  customerId?: number;
}

export interface ApiErrorShape {
  status: number;
  title: string;
  detail?: string;
  errors?: Record<string, string[]>;
  message: string;
  backendOffline?: boolean;
}

export class ApiError extends Error implements ApiErrorShape {
  readonly status: number;
  readonly title: string;
  readonly detail?: string;
  readonly errors?: Record<string, string[]>;
  readonly backendOffline?: boolean;

  constructor(init: ApiErrorShape) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.title = init.title;
    this.detail = init.detail;
    this.errors = init.errors;
    this.backendOffline = init.backendOffline;
  }
}

/** @deprecated Compatibility alias kept for data/tariffs.ts until M2 cleanup */
export type ConnectionType = ServiceTypeCode;

/** @deprecated Compatibility interface kept for data/tariffs.ts until M2 cleanup */
export interface ServicePlan {
  id: string;
  code: string;
  name: string;
  type: ConnectionType;
  category: 'Hourly' | 'Unlimited' | 'Local' | 'STD';
  validityLabel: string;
  rentalUsd: number;
  callRatesSummary?: string;
  localRateCents?: number;
  stdRateUsd?: number;
  mobileMsgRateUsd?: number;
  description: string;
  active: boolean;
  validityMonths?: 1 | 3 | 6 | 12;
  hoursAllowance?: number | null;
  speedKbps?: number | null;
}


// ==================== 8-Step TechLead Workflow & Equipment Demand ====================

export interface PublicEquipmentOption {
  id: number;
  name: string;
  description: string;
  replacementPrice: number;
  inStock: boolean;
}

export interface EquipmentDemandView {
  productId: number;
  productName: string;
  quantityInStock: number;
  committedOrdersCount: number;
  committedQuantity: number;
  incomingPurchaseOrderQty: number;
  shortage: number;
  replacementPrice: number;
}

export interface OrderStagePaymentView {
  id: number;
  stage: 'InitialDeposit' | 'InstallationAdjustment' | string;
  status: 'PendingBilling' | 'Confirmed' | 'Rejected' | 'Refunded' | string;
  operationId: string;
  amount: number;
  method: string;
  reference: string;
  note: string;
  submittedBy: string;
  submittedAt: string;
  retailShopId: number | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  rejectionReason: string | null;
  refundedAmount: number;
  refundedAt: string | null;
  refundedBy: string | null;
  refundReference: string | null;
  refundNote: string | null;
}

export interface SurveyMaterialItemView {
  id: number;
  itemName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  approvedQuantity: number;
  approvedUnitPrice: number;
  note: string | null;
}

export interface SurveyReportView {
  id: number;
  version: number;
  distanceMeters: number | null;
  distanceOk: boolean;
  serverAvailable: boolean;
  landlineFeasible: boolean | null;
  recommendedProductId: number | null;
  recommendedProductName: string | null;
  proposedEquipmentFee: number;
  proposedInstallationFee: number;
  siteNotes: string;
  attachmentDocumentId: number | null;
  attachmentFileName: string | null;
  surveyedBy: string;
  surveyedAt: string;
  decision: 'Pending' | 'Approved' | 'RejectedForResurvey' | 'NotFeasible' | string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  approvedEquipmentFee: number;
  approvedMaterialFee: number;
  approvedInstallationFee: number;
  approvedSubtotal: number;
  taxRate: number;
  taxAmount: number;
  approvedAdditionalTotal: number;
  materials: SurveyMaterialItemView[];
}

export interface InstallationMaterialItemView {
  id: number;
  itemName: string;
  unit: string;
  quantity: number;
  note: string | null;
}

export interface InstallationReportView {
  id: number;
  version: number;
  assignedProductId: number | null;
  assignedProductName: string | null;
  serialNumber: string | null;
  equipmentQuantity: number;
  portOrLineCode: string | null;
  signalTestPassed: boolean;
  measuredSpeedKbps: number | null;
  signalNote: string;
  customerRepresentative: string;
  customerAccepted: boolean;
  handoverNote: string;
  attachmentDocumentId: number | null;
  attachmentFileName: string | null;
  installedBy: string;
  installedAt: string;
  decision: 'Pending' | 'Approved' | 'RejectedForRework' | string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  materials: InstallationMaterialItemView[];
}

export interface OrderWorkflowView {
  order: OrderView;
  depositRequired: number;
  depositCollected: number;
  depositRefunded: number;
  depositStatus: string;
  additionalChargeSubtotal: number;
  additionalChargeTax: number;
  additionalChargeTotal: number;
  additionalChargePaid: number;
  additionalChargeRefunded: number;
  additionalChargeRemaining: number;
  requestedProductId: number | null;
  requestedProductName: string | null;
  stagePayments: OrderStagePaymentView[];
  surveyReports: SurveyReportView[];
  installationReports: InstallationReportView[];
}

export interface StagePaymentSubmitInput {
  amount: number;
  operationId?: string;
  method: string;
  reference: string;
  note?: string | null;
}

export interface SurveyMaterialInput {
  itemName: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  note?: string | null;
}

export interface SubmitSurveyReportInput {
  distanceMeters?: number | null;
  distanceOk: boolean;
  serverAvailable: boolean;
  landlineFeasible?: boolean | null;
  recommendedProductId?: number | null;
  proposedEquipmentFee: number;
  proposedInstallationFee: number;
  siteNotes?: string;
  materials?: SurveyMaterialInput[];
}

export interface ReviewSurveyMaterialInput {
  id: number;
  approvedQuantity: number;
  approvedUnitPrice: number;
}

export interface ReviewSurveyReportInput {
  decision: 'Approved' | 'RejectedForResurvey' | 'NotFeasible';
  approvedEquipmentFee: number;
  approvedInstallationFee: number;
  reviewNote?: string | null;
  materials?: ReviewSurveyMaterialInput[];
}

export interface InstallationMaterialInput {
  itemName: string;
  unit?: string;
  quantity: number;
  note?: string | null;
}

export interface SubmitInstallationReportInput {
  assignedProductId?: number | null;
  serialNumber?: string | null;
  equipmentQuantity?: number | null;
  portOrLineCode?: string | null;
  signalTestPassed: boolean;
  measuredSpeedKbps?: number | null;
  signalNote?: string;
  customerRepresentative: string;
  customerAccepted: boolean;
  handoverNote?: string;
  materials?: InstallationMaterialInput[];
}

export interface ReviewInstallationReportInput {
  decision: 'Approved' | 'RejectedForRework';
  reviewNote?: string | null;
}
