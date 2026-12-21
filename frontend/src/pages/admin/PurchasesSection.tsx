/**
 * Admin hardware purchase order lifecycle, stock demand, and embedded vendor payment management
 * (GET/POST /api/admin/purchases, receive/cancel, /api/admin/vendor-payments, /api/admin/equipment-demand).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, CopyableId, formatUsd, StatusLabel } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getProducts } from '../../services/catalogApi';
import {
  cancelPurchase,
  createPurchase,
  createVendorPayment,
  getEquipmentDemand,
  getPurchases,
  getVendorPayments,
  getVendors,
  receivePurchase,
} from '../../services/inventoryApi';
import type {
  EquipmentDemandView,
  ProductView,
  PurchaseOrderInput,
  PurchaseOrderStatus,
  PurchaseOrderView,
  VendorPaymentInput,
  VendorPaymentMethod,
  VendorPaymentView,
  VendorView,
} from '../../types/nexus';
import {
  extractErrorMessage,
  extractFieldErrors,
  PURCHASE_STATUS_OPTIONS,
  validatePositiveInteger,
  validateUnitPrice,
  VENDOR_PAYMENT_METHOD_OPTIONS,
  type AdminSectionProps,
  type PurchaseOrderRow,
  type VendorPaymentRow,
} from './adminTypes';

interface PurchaseFormState {
  vendorId: number | 0;
  productId: number | 0;
  quantityText: string;
  unitPriceText: string;
  note: string;
}

interface PurchaseFieldErrors {
  vendorId?: string;
  productId?: string;
  quantity?: string;
  unitPrice?: string;
  note?: string;
}

interface PaymentFormState {
  method: VendorPaymentMethod;
  reference: string;
  note: string;
}

interface PaymentFieldErrors {
  reference?: string;
  note?: string;
}

const DEFAULT_PURCHASE_FORM: PurchaseFormState = {
  vendorId: 0,
  productId: 0,
  quantityText: '10',
  unitPriceText: '',
  note: '',
};

const DEFAULT_PAYMENT_FORM: PaymentFormState = {
  method: 'BankTransfer',
  reference: '',
  note: '',
};

function formatDate(raw: string | null): string {
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return raw;
  }
}

function formatPaymentMethod(method: string): string {
  switch (method) {
    case 'BankTransfer':
      return 'Bank Transfer';
    case 'Cheque':
      return 'Cheque';
    case 'Cash':
      return 'Cash';
    default:
      return method;
  }
}

export function PurchasesSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: AdminSectionProps): JSX.Element {
  const toast = useToast();
  const [purchases, setPurchases] = useState<PurchaseOrderView[]>([]);
  const [vendors, setVendors] = useState<VendorView[]>([]);
  const [products, setProducts] = useState<ProductView[]>([]);
  const [equipmentDemand, setEquipmentDemand] = useState<EquipmentDemandView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isDemandDrawerOpen, setIsDemandDrawerOpen] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<PurchaseFormState>(DEFAULT_PURCHASE_FORM);
  const [createFieldErrors, setCreateFieldErrors] = useState<PurchaseFieldErrors>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [receivingPo, setReceivingPo] = useState<PurchaseOrderView | null>(null);
  const [receiving, setReceiving] = useState(false);

  const [cancellingPo, setCancellingPo] = useState<PurchaseOrderView | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // Embedded Vendor Payments Drawer state
  const [paymentDrawerPoId, setPaymentDrawerPoId] = useState<number | null>(null);
  const [poPayments, setPoPayments] = useState<VendorPaymentView[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [paymentsLoadError, setPaymentsLoadError] = useState<string | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentFormState>(DEFAULT_PAYMENT_FORM);
  const [paymentFieldErrors, setPaymentFieldErrors] = useState<PaymentFieldErrors>({});
  const [paymentSubmitError, setPaymentSubmitError] = useState<string | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);

  const hasLoadedOnceRef = useRef(false);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const paymentsReqSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      if (!isMountedRef.current) return;
      const seq = ++requestSeqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [poData, vendorData, prodData, demandData] = await Promise.all([
          getPurchases(statusFilter !== 'ALL' ? statusFilter : undefined),
          getVendors().catch(() => [] as VendorView[]),
          getProducts().catch(() => [] as ProductView[]),
          getEquipmentDemand().catch(() => [] as EquipmentDemandView[]),
        ]);
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setPurchases(poData);
        setVendors(vendorData);
        setProducts(prodData);
        setEquipmentDemand(demandData);
        onCountChange(poData.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load purchase orders.'));
      } finally {
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [statusFilter, onCountChange, onRefreshingChange],
  );

  useEffect(() => {
    const isSilent =
      hasLoadedOnceRef.current && refreshTrigger !== lastRefreshTriggerRef.current;
    lastRefreshTriggerRef.current = refreshTrigger;
    hasLoadedOnceRef.current = true;
    void loadData(isSilent);
  }, [loadData, refreshTrigger]);

  const activeVendors = useMemo(() => vendors.filter((v) => v.active), [vendors]);
  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const vendorSelectOptions = useMemo(
    () =>
      activeVendors.map((v) => ({
        value: String(v.id),
        label: `${v.code} - ${v.name}`,
      })),
    [activeVendors],
  );

  const productSelectOptions = useMemo(
    () =>
      activeProducts.map((p) => ({
        value: String(p.id),
        label: `${p.name} (Stock: ${p.quantityInStock})`,
      })),
    [activeProducts],
  );

  const shortageItems = useMemo(
    () => equipmentDemand.filter((d) => d.shortage > 0),
    [equipmentDemand],
  );

  const filteredPurchases = useMemo<PurchaseOrderRow[]>(() => {
    const needle = searchQuery.trim().toLowerCase();
    return purchases
      .filter((item) => {
        if (statusFilter !== 'ALL' && item.status !== statusFilter) {
          return false;
        }
        if (!needle) return true;
        return (
          item.orderNumber.toLowerCase().includes(needle) ||
          item.vendorName.toLowerCase().includes(needle) ||
          item.productName.toLowerCase().includes(needle) ||
          (item.note && item.note.toLowerCase().includes(needle))
        );
      })
      .sort((a, b) => new Date(b.orderedAt).getTime() - new Date(a.orderedAt).getTime())
      .map((item) => ({ ...item }));
  }, [purchases, statusFilter, searchQuery]);

  const pagination = useClientPagination(filteredPurchases, {
    resetKey: `${statusFilter}:${searchQuery.trim().toLowerCase()}`,
  });

  const activePaymentPo = useMemo(
    () => (paymentDrawerPoId !== null ? purchases.find((p) => p.id === paymentDrawerPoId) ?? null : null),
    [purchases, paymentDrawerPoId],
  );

  const activePoRemaining = useMemo(() => {
    if (!activePaymentPo) return 0;
    return Math.max(0, Number((activePaymentPo.totalAmount - activePaymentPo.paidAmount).toFixed(2)));
  }, [activePaymentPo]);

  const poPaymentRows = useMemo<VendorPaymentRow[]>(
    () =>
      [...poPayments]
        .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime())
        .map((item) => ({ ...item })),
    [poPayments],
  );

  const poPaymentsPagination = useClientPagination(poPaymentRows, {
    resetKey: String(paymentDrawerPoId ?? ''),
  });

  const parsedQty = Number(createForm.quantityText) || 0;
  const parsedPrice = Number(createForm.unitPriceText) || 0;
  const liveTotalAmount = parsedQty > 0 && parsedPrice > 0 ? parsedQty * parsedPrice : 0;

  const openCreateDialog = () => {
    const initialVendor = activeVendors.length > 0 ? activeVendors[0]!.id : 0;
    const initialProduct = activeProducts.length > 0 ? activeProducts[0]!.id : 0;
    const defaultPrice =
      activeProducts.length > 0 ? String(activeProducts[0]!.replacementPrice || '50.00') : '50.00';

    setCreateForm({
      vendorId: initialVendor,
      productId: initialProduct,
      quantityText: '20',
      unitPriceText: defaultPrice,
      note: '',
    });
    setCreateFieldErrors({});
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const openCreateFromDemand = (demand: EquipmentDemandView) => {
    setIsDemandDrawerOpen(false);
    setCreateForm({
      vendorId: activeVendors[0]?.id ?? 0,
      productId: demand.productId,
      quantityText: String(Math.max(demand.shortage, 1)),
      unitPriceText: demand.replacementPrice > 0 ? String(demand.replacementPrice) : '',
      note: `Replenishment for ${demand.committedOrdersCount} active order(s).`,
    });
    setCreateFieldErrors({});
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const loadPaymentsForPo = useCallback(async (poId: number) => {
    const seq = ++paymentsReqSeqRef.current;
    setLoadingPayments(true);
    setPaymentsLoadError(null);
    try {
      const items = await getVendorPayments(poId);
      if (!isMountedRef.current || seq !== paymentsReqSeqRef.current) return;
      setPoPayments(items);
    } catch (err) {
      if (!isMountedRef.current || seq !== paymentsReqSeqRef.current) return;
      setPaymentsLoadError(extractErrorMessage(err, 'Failed to load vendor payments.'));
    } finally {
      if (isMountedRef.current && seq === paymentsReqSeqRef.current) {
        setLoadingPayments(false);
      }
    }
  }, []);

  const openPaymentsDrawer = (po: PurchaseOrderView) => {
    setPaymentDrawerPoId(po.id);
    setPoPayments([]);
    setPaymentsLoadError(null);
    setPaymentFieldErrors({});
    setPaymentSubmitError(null);
    setPaymentForm({
      method: 'BankTransfer',
      reference: '',
      note: '',
    });
    void loadPaymentsForPo(po.id);
  };

  const handleProductChange = (productIdStr: string) => {
    const prodId = Number(productIdStr);
    const prod = activeProducts.find((p) => p.id === prodId);
    setCreateForm((prev) => ({
      ...prev,
      productId: prodId,
      unitPriceText:
        prod && prod.replacementPrice > 0 ? String(prod.replacementPrice) : prev.unitPriceText,
    }));
    setCreateFieldErrors((prev) => ({ ...prev, productId: undefined }));
  };

  const handleCreateSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (creating) return;

    const errors: PurchaseFieldErrors = {};
    if (!createForm.vendorId) {
      errors.vendorId = 'Please select a hardware vendor.';
    }
    if (!createForm.productId) {
      errors.productId = 'Please select an equipment product.';
    }

    const qtyCheck = validatePositiveInteger(createForm.quantityText, 'Quantity', 100000);
    if (!qtyCheck.valid || qtyCheck.value <= 0) {
      errors.quantity = qtyCheck.valid ? 'Quantity must be at least 1 unit.' : qtyCheck.message;
    }

    const priceCheck = validateUnitPrice(createForm.unitPriceText, 'Unit Price');
    if (!priceCheck.valid) {
      errors.unitPrice = priceCheck.message;
    }

    if (createForm.note.trim().length > 300) {
      errors.note = 'Note must be 300 characters or fewer.';
    }

    setCreateFieldErrors(errors);
    setCreateError(null);
    if (Object.keys(errors).length > 0) return;

    const payload: PurchaseOrderInput = {
      vendorId: createForm.vendorId,
      productId: createForm.productId,
      quantity: qtyCheck.valid ? qtyCheck.value : 0,
      unitPrice: priceCheck.valid ? priceCheck.value : 0,
      note: createForm.note.trim() || null,
    };

    setCreating(true);
    try {
      const created = await createPurchase(payload);
      if (!isMountedRef.current) return;
      setIsCreateOpen(false);
      toast({ body: `Purchase order ${created.orderNumber} placed to ${created.vendorName}.` });
      pagination.focusItem((item) => item.id === created.id);
      await loadData(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      const serverFields = extractFieldErrors(err);
      setCreateFieldErrors((prev) => ({
        ...prev,
        vendorId: serverFields.vendorid ?? prev.vendorId,
        productId: serverFields.productid ?? prev.productId,
        quantity: serverFields.quantity ?? prev.quantity,
        unitPrice: serverFields.unitprice ?? prev.unitPrice,
        note: serverFields.note ?? prev.note,
      }));
      setCreateError(extractErrorMessage(err, 'Could not create purchase order.'));
    } finally {
      if (isMountedRef.current) setCreating(false);
    }
  };

  const handleConfirmReceive = async () => {
    if (receiving || !receivingPo) return;
    setReceiving(true);
    setLoadError(null);
    try {
      const updated = await receivePurchase(receivingPo.id);
      if (!isMountedRef.current) return;
      setReceivingPo(null);
      toast({
        body: `Purchase order ${updated.orderNumber} received. Stock increased by ${updated.quantity} units.`,
      });
      pagination.focusItem((item) => item.id === updated.id);
      await loadData(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setReceivingPo(null);
      setLoadError(extractErrorMessage(err, 'Failed to mark purchase order as received.'));
    } finally {
      if (isMountedRef.current) setReceiving(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (cancelling || !cancellingPo) return;
    setCancelling(true);
    setLoadError(null);
    try {
      const updated = await cancelPurchase(cancellingPo.id);
      if (!isMountedRef.current) return;
      setCancellingPo(null);
      toast({ body: `Purchase order ${updated.orderNumber} cancelled.` });
      pagination.focusItem((item) => item.id === updated.id);
      await loadData(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setCancellingPo(null);
      setLoadError(extractErrorMessage(err, 'Failed to cancel purchase order.'));
    } finally {
      if (isMountedRef.current) setCancelling(false);
    }
  };

  const handleRecordPaymentSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingPayment || !activePaymentPo || activePoRemaining <= 0) return;

    const errors: PaymentFieldErrors = {};
    if (paymentForm.reference.trim().length > 100) {
      errors.reference = 'Reference must be 100 characters or fewer.';
    }
    if (paymentForm.note.trim().length > 300) {
      errors.note = 'Note must be 300 characters or fewer.';
    }

    setPaymentFieldErrors(errors);
    setPaymentSubmitError(null);
    if (Object.keys(errors).length > 0) return;

    const payload: VendorPaymentInput = {
      purchaseOrderId: activePaymentPo.id,
      amount: activePoRemaining,
      method: paymentForm.method,
      reference: paymentForm.reference.trim() || null,
      note: paymentForm.note.trim() || null,
    };

    setSubmittingPayment(true);
    try {
      const recorded = await createVendorPayment(payload);
      if (!isMountedRef.current) return;
      toast({
        body: `Recorded full payment of ${formatUsd(recorded.amount)} (${recorded.paymentNumber}) for ${activePaymentPo.orderNumber}.`,
      });
      setPaymentForm({
        method: paymentForm.method,
        reference: '',
        note: '',
      });
      setPaymentFieldErrors({});
      await Promise.all([loadPaymentsForPo(activePaymentPo.id), loadData(true)]);
    } catch (err) {
      if (!isMountedRef.current) return;
      const serverFields = extractFieldErrors(err);
      setPaymentFieldErrors((prev) => ({
        ...prev,
        reference: serverFields.reference ?? prev.reference,
        note: serverFields.note ?? prev.note,
      }));
      setPaymentSubmitError(extractErrorMessage(err, 'Could not record vendor payment.'));
    } finally {
      if (isMountedRef.current) setSubmittingPayment(false);
    }
  };

  const renderStatus = (status: PurchaseOrderStatus) => {
    switch (status) {
      case 'Ordered':
        return <Token size="sm" color="orange" label="Ordered" />;
      case 'Received':
        return <Token size="sm" color="green" label="Received" />;
      case 'Cancelled':
        return <Token size="sm" color="gray" label="Cancelled" />;
    }
  };

  const renderPaymentStatus = (row: PurchaseOrderRow) => {
    const isPaid = row.paymentStatus === 'Paid';
    return (
      <VStack gap={0.5}>
        <HStack gap={1.5} vAlign="center" wrap="nowrap">
          {isPaid ? (
            <StatusLabel variant="success" label="Paid" />
          ) : (
            <StatusLabel variant="error" label="Unpaid" />
          )}
        </HStack>
        <Text type="supporting" size="sm" hasTabularNumbers>
          {formatUsd(row.totalAmount)}
        </Text>
      </VStack>
    );
  };

  const columns: TableColumn<PurchaseOrderRow>[] = [
    {
      key: 'orderNumber',
      header: 'PO Number',
      width: pixel(175),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <CopyableId value={row.orderNumber} label="PO" />
          <Text type="supporting" size="sm">
            {formatDate(row.orderedAt)}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'vendor',
      header: 'Vendor & Product',
      width: proportional(1.4, { minWidth: 160 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.vendorName}</Text>
          <Text type="supporting" size="sm">
            {row.productName}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'quantity',
      header: 'Qty / Total',
      width: pixel(135),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold" hasTabularNumbers>
            {formatUsd(row.totalAmount)}
          </Text>
          <Text type="supporting" size="sm" hasTabularNumbers>
            {`${row.quantity} × ${formatUsd(row.unitPrice)}`}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(135),
      renderCell: (row) => (
        <VStack gap={0.5} hAlign="start">
          {renderStatus(row.status)}
          {row.receivedAt && (
            <Text type="supporting" size="sm">
              {`In: ${formatDate(row.receivedAt)}`}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'paymentStatus',
      header: 'Payment',
      width: pixel(155),
      renderCell: (row) => renderPaymentStatus(row),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(245),
      align: 'end',
      renderCell: (row) => {
        const moreItems: DropdownMenuOption[] =
          row.status === 'Ordered'
            ? [
                {
                  id: 'cancel',
                  label: 'Cancel Order',
                  variant: 'destructive',
                  onClick: () => setCancellingPo(row),
                },
              ]
            : [];

        return (
          <HStack gap={1.5} hAlign="end" vAlign="center" wrap="nowrap">
            {row.status === 'Ordered' && (
              <Button
                size="sm"
                variant="primary"
                label="Receive"
                onClick={() => setReceivingPo(row)}
              />
            )}
            <Button
              size="sm"
              variant="secondary"
              label="Payments"
              onClick={() => openPaymentsDrawer(row)}
            />
            {moreItems.length > 0 && (
              <MoreMenu
                size="sm"
                variant="ghost"
                alignment="end"
                label="More order actions"
                items={moreItems}
              />
            )}
          </HStack>
        );
      },
    },
  ];

  const paymentHistoryColumns: TableColumn<VendorPaymentRow>[] = [
    {
      key: 'paymentNumber',
      header: 'Payment',
      width: proportional(1.2, { minWidth: 145 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <CopyableId value={row.paymentNumber} label="Payment" />
          <Text type="supporting" size="sm">
            {formatDate(row.paidAt)}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'method',
      header: 'Method & Ref',
      width: proportional(1.2, { minWidth: 140 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="medium">{formatPaymentMethod(row.method)}</Text>
          {(row.reference || row.note) && (
            <Text type="supporting" size="sm">
              {[row.reference, row.note].filter(Boolean).join(' · ')}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      width: pixel(105),
      align: 'end',
      renderCell: (row) => (
        <Text weight="semibold" hasTabularNumbers>
          {formatUsd(row.amount)}
        </Text>
      ),
    },
  ];

  return (
    <VStack gap={4}>
      {shortageItems.length > 0 && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          title={`${shortageItems.length} equipment item${shortageItems.length > 1 ? 's' : ''} below active order demand`}
          description={shortageItems
            .map((item) => `${item.productName} (short ${item.shortage})`)
            .join(', ')}
          endContent={
            <Button
              size="sm"
              variant="secondary"
              label="View Stock Demand"
              onClick={() => setIsDemandDrawerOpen(true)}
            />
          }
        />
      )}

      <Card padding={6}>
        <VStack gap={5}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Selector
                label="Status Filter"
                isLabelHidden
                options={PURCHASE_STATUS_OPTIONS}
                value={statusFilter}
                onChange={setStatusFilter}
              />
              <TextInput
                type="search"
                label="Filter Orders"
                isLabelHidden
                placeholder="Search PO #, vendor, product..."
                startIcon={<Icon icon="search" />}
                hasClear
                width={260}
                value={searchQuery}
                onChange={setSearchQuery}
              />
            </HStack>

            <HStack gap={2} vAlign="center" wrap="wrap">
              {equipmentDemand.length > 0 && (
                <Button
                  variant="secondary"
                  label={
                    shortageItems.length > 0
                      ? `Stock Demand (${shortageItems.length})`
                      : 'Stock Demand'
                  }
                  onClick={() => setIsDemandDrawerOpen(true)}
                />
              )}
              <Button variant="primary" label="New Purchase Order" onClick={openCreateDialog} />
            </HStack>
          </HStack>

          <ApiErrorBanner
            title="Purchase orders error"
            error={loadError}
            onDismiss={() => setLoadError(null)}
          />

          {loading && purchases.length === 0 ? (
            <Center padding={8}>
              <VStack gap={3} hAlign="center">
                <Spinner size="lg" label="Loading purchase orders..." />
                <Text type="supporting">Fetching vendor procurement records...</Text>
              </VStack>
            </Center>
          ) : (
            <>
              <Table<PurchaseOrderRow>
                aria-label="Equipment Purchase Orders"
                density="compact"
                dividers="rows"
                hasHover
                idKey="id"
                columns={columns}
                data={pagination.paginatedItems}
                rowIndexStart={pagination.rowIndexStart}
                rowCount={pagination.totalItems}
                emptyState={
                  <EmptyState
                    title="No purchase orders found"
                    description={
                      searchQuery.trim() || statusFilter !== 'ALL'
                        ? 'No purchase orders match your current filters.'
                        : 'Place equipment orders to suppliers to restock modems, routers, and hardware.'
                    }
                    icon={<Icon icon="info" />}
                    actions={
                      searchQuery.trim() || statusFilter !== 'ALL' ? (
                        <Button
                          variant="secondary"
                          label="Reset Filters"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('ALL');
                          }}
                        />
                      ) : (
                        <Button variant="primary" label="New Purchase Order" onClick={openCreateDialog} />
                      )
                    }
                  />
                }
              />
              <TablePaginationFooter
                page={pagination.page}
                pageSize={pagination.pageSize}
                totalItems={pagination.totalItems}
                onPageChange={pagination.setPage}
                onPageSizeChange={pagination.setPageSize}
                label="Purchases pagination"
              />
            </>
          )}
        </VStack>

        {/* Stock Demand vs Inventory Drawer */}
        <Drawer
          isOpen={isDemandDrawerOpen}
          onOpenChange={setIsDemandDrawerOpen}
          purpose="info"
          side="end"
          width={560}
          label="Equipment Demand vs Stock"
        >
          <Layout
            header={
              <DrawerHeader
                title="Equipment Demand vs Stock"
                subtitle="Compare warehouse inventory against committed orders and incoming POs."
                onOpenChange={setIsDemandDrawerOpen}
              />
            }
            content={
              <LayoutContent>
                {equipmentDemand.length === 0 ? (
                  <EmptyState
                    title="No active equipment demand"
                    description="Active hardware demand metrics will appear here."
                    icon={<Icon icon="info" />}
                    isCompact
                  />
                ) : (
                  <VStack gap={3}>
                    {equipmentDemand.map((d) => (
                      <Card key={d.productId} variant="muted" padding={3}>
                        <VStack gap={2}>
                          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                            <Text weight="semibold">{d.productName}</Text>
                            <Token
                              size="sm"
                              color={d.shortage > 0 ? 'red' : 'green'}
                              label={d.shortage > 0 ? `Short ${d.shortage}` : 'In Stock'}
                            />
                          </HStack>
                          <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                            <HStack gap={3} wrap="wrap">
                              <Text type="supporting" size="sm" hasTabularNumbers>
                                Stock: {d.quantityInStock}
                              </Text>
                              <Text type="supporting" size="sm" hasTabularNumbers>
                                Needed: {d.committedQuantity} ({d.committedOrdersCount})
                              </Text>
                              <Text type="supporting" size="sm" hasTabularNumbers>
                                Incoming PO: {d.incomingPurchaseOrderQty}
                              </Text>
                            </HStack>
                            {d.shortage > 0 && (
                              <Button
                                size="sm"
                                variant="primary"
                                label={`Create PO (${Math.max(d.shortage, 1)})`}
                                onClick={() => openCreateFromDemand(d)}
                              />
                            )}
                          </HStack>
                        </VStack>
                      </Card>
                    ))}
                  </VStack>
                )}
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack hAlign="end">
                  <Button
                    variant="secondary"
                    label="Close"
                    onClick={() => setIsDemandDrawerOpen(false)}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Drawer>

        {/* Embedded PO Vendor Payments Drawer */}
        <Drawer
          isOpen={activePaymentPo !== null}
          onOpenChange={(open) => {
            if (!open && !submittingPayment) setPaymentDrawerPoId(null);
          }}
          purpose="form"
          side="end"
          width={560}
          label="Purchase Order Payments"
        >
          <Layout
            header={
              <DrawerHeader
                title={
                  activePaymentPo
                    ? `Payments · ${activePaymentPo.orderNumber}`
                    : 'Purchase Order Payments'
                }
                subtitle={
                  activePaymentPo
                    ? `${activePaymentPo.vendorName} · ${activePaymentPo.productName}`
                    : undefined
                }
                onOpenChange={(open) => {
                  if (!open && !submittingPayment) setPaymentDrawerPoId(null);
                }}
              />
            }
            content={
              <LayoutContent>
                {activePaymentPo && (
                  <VStack gap={5}>
                    <Card variant="muted" padding={3}>
                      <Grid columns={{ minWidth: 120, max: 3 }} gap={3}>
                        <VStack gap={0.5}>
                          <Text type="supporting" size="sm">
                            PO Total
                          </Text>
                          <Text weight="semibold" hasTabularNumbers>
                            {formatUsd(activePaymentPo.totalAmount)}
                          </Text>
                        </VStack>
                        <VStack gap={0.5}>
                          <Text type="supporting" size="sm">
                            Paid
                          </Text>
                          <Text weight="semibold" hasTabularNumbers>
                            {formatUsd(activePaymentPo.paidAmount)}
                          </Text>
                        </VStack>
                        <VStack gap={0.5}>
                          <Text type="supporting" size="sm">
                            Balance Due
                          </Text>
                          <Text weight="semibold" hasTabularNumbers>
                            {formatUsd(activePoRemaining)}
                          </Text>
                        </VStack>
                      </Grid>
                    </Card>

                    {activePaymentPo.status === 'Cancelled' ? (
                      <Banner
                        status="info"
                        container="section"
                        collapsible={false}
                        title="Order Cancelled"
                        description="Payments cannot be recorded against a cancelled purchase order."
                      />
                    ) : activePoRemaining > 0 ? (
                      <Card padding={4}>
                        <VStack gap={4}>
                          <Heading level={3}>Settle Vendor Payment (Full Balance)</Heading>
                          <ApiErrorBanner
                            title="Could not record payment"
                            error={paymentSubmitError}
                            onDismiss={() => setPaymentSubmitError(null)}
                          />
                          <form
                            id="po-vendor-payment-form"
                            onSubmit={(e) => void handleRecordPaymentSubmit(e)}
                          >
                            <FormLayout>
                              <Card variant="muted" padding={3}>
                                <Text weight="bold" hasTabularNumbers>
                                  {formatUsd(activePoRemaining)}
                                </Text>
                              </Card>
                              <Selector
                                label="Method"
                                isRequired
                                options={VENDOR_PAYMENT_METHOD_OPTIONS}
                                value={paymentForm.method}
                                onChange={(value) =>
                                  setPaymentForm((prev) => ({
                                    ...prev,
                                    method: value as VendorPaymentMethod,
                                  }))
                                }
                              />
                              <TextInput
                                label="Reference"
                                placeholder="Bank transfer ref, cheque #, or receipt"
                                isOptional
                                value={paymentForm.reference}
                                onChange={(value) => {
                                  setPaymentForm((prev) => ({ ...prev, reference: value }));
                                  setPaymentFieldErrors((prev) => ({
                                    ...prev,
                                    reference: undefined,
                                  }));
                                }}
                                status={
                                  paymentFieldErrors.reference
                                    ? { type: 'error', message: paymentFieldErrors.reference }
                                    : undefined
                                }
                              />
                              <TextArea
                                label="Note"
                                placeholder="Optional settlement note..."
                                isOptional
                                rows={2}
                                maxLength={300}
                                value={paymentForm.note}
                                onChange={(value) => {
                                  setPaymentForm((prev) => ({ ...prev, note: value }));
                                  setPaymentFieldErrors((prev) => ({ ...prev, note: undefined }));
                                }}
                                status={
                                  paymentFieldErrors.note
                                    ? { type: 'error', message: paymentFieldErrors.note }
                                    : undefined
                                }
                              />
                              <HStack hAlign="end">
                                <Button
                                  type="submit"
                                  variant="primary"
                                  size="sm"
                                  label={`Pay Full Balance (${formatUsd(activePoRemaining)})`}
                                  isLoading={submittingPayment}
                                  isDisabled={submittingPayment}
                                />
                              </HStack>
                            </FormLayout>
                          </form>
                        </VStack>
                      </Card>
                    ) : (
                      <Banner
                        status="success"
                        container="section"
                        collapsible={false}
                        title="Purchase Order Settled"
                        description="Full balance has been paid to this vendor."
                      />
                    )}

                    <VStack gap={3}>
                      <Heading level={3}>Payment History</Heading>
                      <ApiErrorBanner
                        title="Payment history error"
                        error={paymentsLoadError}
                        onDismiss={() => setPaymentsLoadError(null)}
                      />
                      {loadingPayments ? (
                        <Center padding={6}>
                          <Spinner size="md" label="Loading payments..." />
                        </Center>
                      ) : (
                        <>
                          <Table<VendorPaymentRow>
                            aria-label="Purchase Order Payment History"
                            density="compact"
                            dividers="rows"
                            idKey="id"
                            columns={paymentHistoryColumns}
                            data={poPaymentsPagination.paginatedItems}
                            rowIndexStart={poPaymentsPagination.rowIndexStart}
                            rowCount={poPaymentsPagination.totalItems}
                            emptyState={
                              <EmptyState
                                title="No payments recorded"
                                description="Disbursements recorded for this purchase order will appear here."
                                icon={<Icon icon="info" />}
                                isCompact
                              />
                            }
                          />
                          <TablePaginationFooter
                            page={poPaymentsPagination.page}
                            pageSize={poPaymentsPagination.pageSize}
                            totalItems={poPaymentsPagination.totalItems}
                            onPageChange={poPaymentsPagination.setPage}
                            onPageSizeChange={poPaymentsPagination.setPageSize}
                            label="Purchase order payment history pagination"
                          />
                        </>
                      )}
                    </VStack>
                  </VStack>
                )}
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack hAlign="end">
                  <Button
                    variant="secondary"
                    label="Close"
                    isDisabled={submittingPayment}
                    onClick={() => setPaymentDrawerPoId(null)}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Drawer>

        {/* Create PO Drawer */}
        <Drawer
          isOpen={isCreateOpen}
          onOpenChange={(open) => {
            if (!open && !creating) setIsCreateOpen(false);
          }}
          purpose="form"
          side="end"
          width={500}
          label="Place Purchase Order"
        >
          <Layout
            header={
              <DrawerHeader
                title="Place Equipment Purchase Order"
                subtitle="Issue a procurement order to an equipment vendor."
                onOpenChange={(open) => {
                  if (!open && !creating) setIsCreateOpen(false);
                }}
              />
            }
            content={
              <LayoutContent>
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Could not place order"
                    error={createError}
                    onDismiss={() => setCreateError(null)}
                  />
                  <form id="create-po-form" onSubmit={(e) => void handleCreateSubmit(e)}>
                    <FormLayout>
                      <Selector
                        label="Equipment Vendor"
                        isRequired
                        options={vendorSelectOptions}
                        value={String(createForm.vendorId)}
                        onChange={(value) => {
                          setCreateForm((prev) => ({ ...prev, vendorId: Number(value) }));
                          setCreateFieldErrors((prev) => ({ ...prev, vendorId: undefined }));
                        }}
                        status={
                          createFieldErrors.vendorId
                            ? { type: 'error', message: createFieldErrors.vendorId }
                            : undefined
                        }
                      />
                      <Selector
                        label="Hardware Product"
                        isRequired
                        options={productSelectOptions}
                        value={String(createForm.productId)}
                        onChange={handleProductChange}
                        status={
                          createFieldErrors.productId
                            ? { type: 'error', message: createFieldErrors.productId }
                            : undefined
                        }
                      />
                      <TextInput
                        label="Quantity to Order"
                        inputMode="numeric"
                        placeholder="e.g. 50"
                        description="Units to manufacture and ship."
                        isRequired
                        value={createForm.quantityText}
                        onChange={(value) => {
                          setCreateForm((prev) => ({ ...prev, quantityText: value }));
                          setCreateFieldErrors((prev) => ({ ...prev, quantity: undefined }));
                        }}
                        status={
                          createFieldErrors.quantity
                            ? { type: 'error', message: createFieldErrors.quantity }
                            : undefined
                        }
                      />
                      <TextInput
                        label="Unit Price (USD)"
                        inputMode="decimal"
                        placeholder="e.g. 45.00"
                        description="Price per unit agreed with vendor."
                        isRequired
                        value={createForm.unitPriceText}
                        onChange={(value) => {
                          setCreateForm((prev) => ({ ...prev, unitPriceText: value }));
                          setCreateFieldErrors((prev) => ({ ...prev, unitPrice: undefined }));
                        }}
                        status={
                          createFieldErrors.unitPrice
                            ? { type: 'error', message: createFieldErrors.unitPrice }
                            : undefined
                        }
                      />

                      <Card variant="muted" padding={4}>
                        <HStack hAlign="between" vAlign="center">
                          <VStack gap={0.5}>
                            <Text type="supporting" size="sm">
                              Total Order Amount
                            </Text>
                            <Heading level={2} type="display-3">
                              {formatUsd(liveTotalAmount)}
                            </Heading>
                          </VStack>
                          <Token
                            size="sm"
                            color="blue"
                            label={`${parsedQty} units @ ${formatUsd(parsedPrice)}`}
                          />
                        </HStack>
                      </Card>

                      <TextArea
                        label="Procurement Note / PO Terms"
                        placeholder="Delivery warehouse, expected arrival date, payment terms..."
                        isOptional
                        rows={3}
                        maxLength={300}
                        value={createForm.note}
                        onChange={(value) => {
                          setCreateForm((prev) => ({ ...prev, note: value }));
                          setCreateFieldErrors((prev) => ({ ...prev, note: undefined }));
                        }}
                        status={
                          createFieldErrors.note
                            ? { type: 'error', message: createFieldErrors.note }
                            : undefined
                        }
                      />
                    </FormLayout>
                  </form>
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack hAlign="end" gap={2}>
                  <Button
                    variant="ghost"
                    label="Cancel"
                    isDisabled={creating}
                    onClick={() => setIsCreateOpen(false)}
                  />
                  <Button
                    type="submit"
                    form="create-po-form"
                    variant="primary"
                    label="Place Purchase Order"
                    isLoading={creating}
                    isDisabled={creating}
                  />
                </HStack>
              </LayoutFooter>
            }
          />
        </Drawer>

        <AlertDialog
          isOpen={receivingPo !== null}
          onOpenChange={(open) => {
            if (!open && !receiving) setReceivingPo(null);
          }}
          title="Receive Equipment into Inventory?"
          description={
            receivingPo
              ? `Confirming receipt of purchase order "${receivingPo.orderNumber}" will add ${receivingPo.quantity} units of "${receivingPo.productName}" directly to warehouse inventory.`
              : ''
          }
          cancelLabel="Cancel"
          actionLabel="Receive & Stock In"
          actionVariant="primary"
          isActionLoading={receiving}
          onAction={() => void handleConfirmReceive()}
        />

        <AlertDialog
          isOpen={cancellingPo !== null}
          onOpenChange={(open) => {
            if (!open && !cancelling) setCancellingPo(null);
          }}
          title="Cancel Purchase Order?"
          description={
            cancellingPo
              ? `Are you sure you want to cancel purchase order "${cancellingPo.orderNumber}" placed to "${cancellingPo.vendorName}"? This action cannot be reversed.`
              : ''
          }
          cancelLabel="Cancel"
          actionLabel="Cancel Order"
          actionVariant="destructive"
          isActionLoading={cancelling}
          onAction={() => void handleConfirmCancel()}
        />
      </Card>
    </VStack>
  );
}
