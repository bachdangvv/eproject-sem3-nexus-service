/**
 * Retail walk-in order creation, online customer request confirmation, and tariff reference drawer section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Code } from '@astryxdesign/core/Code';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ActionIconButton } from '../../components/ActionIconButton';
import {
  ApiErrorBanner,
  CopyableId,
  formatUsd,
  ServiceTypeToken,
} from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import {
  computeBillAmounts,
  formatPlanCycleLabel,
  formatPlanPriceWithCycle,
  SECURITY_DEPOSIT_USD,
} from '../../data/tariffs';
import { useClientPagination } from '../../hooks/useClientPagination';
import { RoutePath, useRouter } from '../../router/router';
import { getCities, getPlans } from '../../services/catalogApi';
import { getPublicEquipment } from '../../services/publicApi';
import {
  confirmRequest,
  createRequest,
  getCustomers,
  getRequests,
} from '../../services/operationsApi';
import type {
  CityView,
  CustomerView,
  OrderView,
  PlanView,
  PublicEquipmentOption,
  RequestView,
  ServiceTypeCode,
} from '../../types/nexus';
import {
  extractErrorMessage,
  extractFieldErrors,
  SERVICE_TYPE_LABELS,
  type RequestRow,
  type RetailSectionProps,
} from './retailTypes';

interface RequestFieldErrors {
  customerId?: string;
  planId?: string;
  connectionCount?: string;
}

type TariffPlanRow = PlanView & Record<string, unknown>;
type TariffTypeFilter = 'ALL' | ServiceTypeCode;

export function RetailRequestsSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: RetailSectionProps): JSX.Element {
  const toast = useToast();
  const { navigate } = useRouter();

  const [requests, setRequests] = useState<RequestView[]>([]);
  const [customers, setCustomers] = useState<CustomerView[]>([]);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [cities, setCities] = useState<CityView[]>([]);
  const [equipmentOptions, setEquipmentOptions] = useState<PublicEquipmentOption[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [autoConfirmError, setAutoConfirmError] = useState<string | null>(null);
  const [lastConfirmedOrder, setLastConfirmedOrder] = useState<OrderView | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [customerLookupQuery, setCustomerLookupQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState('');
  const [connectionCount, setConnectionCount] = useState('1');
  const [hasNexusLandline, setHasNexusLandline] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RequestFieldErrors>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState<RequestView | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);

  const [isTariffsOpen, setIsTariffsOpen] = useState(false);
  const [tariffTypeFilter, setTariffTypeFilter] = useState<TariffTypeFilter>('ALL');
  const [tariffSearch, setTariffSearch] = useState('');

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const catalogSeqRef = useRef(0);
  const customerLookupSeqRef = useRef(0);
  const lastCustomerLookupRef = useRef('');
  const hasLoadedOnceRef = useRef(false);
  const creatingRef = useRef(false);
  const confirmingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadCatalogOptions = useCallback(async () => {
    if (!isMountedRef.current) return;
    const seq = ++catalogSeqRef.current;
    try {
      const [customerList, planList, cityList, equipList] = await Promise.all([
        getCustomers(),
        getPlans(),
        getCities(),
        getPublicEquipment().catch(() => [] as PublicEquipmentOption[]),
      ]);
      if (!isMountedRef.current || seq !== catalogSeqRef.current) return;
      setCustomers(customerList);
      setPlans(planList.filter((p) => p.active));
      setCities(cityList);
      setEquipmentOptions(equipList);
      setCatalogLoaded(true);
    } catch {
      if (!isMountedRef.current || seq !== catalogSeqRef.current) return;
      setCatalogLoaded(true);
    }
  }, []);

  const loadRequests = useCallback(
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
        const data = await getRequests();
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setRequests(data);
        onCountChange(data.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load pending connection requests.'));
      } finally {
        if (isMountedRef.current && seq === requestSeqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [onCountChange, onRefreshingChange],
  );

  useEffect(() => {
    const isSilent = hasLoadedOnceRef.current && refreshTrigger > 0;
    hasLoadedOnceRef.current = true;
    void loadRequests(isSilent);
    void loadCatalogOptions();
  }, [loadCatalogOptions, loadRequests, refreshTrigger]);

  useEffect(() => {
    if (!isCreateOpen) return;
    const trimmed = customerLookupQuery.trim();
    if (trimmed === lastCustomerLookupRef.current) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const seq = ++customerLookupSeqRef.current;
      lastCustomerLookupRef.current = trimmed;
      getCustomers(trimmed || undefined)
        .then((list) => {
          if (!cancelled && isMountedRef.current && seq === customerLookupSeqRef.current) {
            setCustomers(list);
          }
        })
        .catch(() => {
          // Preserve existing customer list on lookup failure
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerLookupQuery, isCreateOpen]);

  const cityNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const city of cities) {
      map.set(city.code, city.name);
    }
    return map;
  }, [cities]);

  const formatCityDisplay = useCallback(
    (cityCode: string): string => {
      const cityName = cityNameByCode.get(cityCode);
      return cityName ? `${cityCode} — ${cityName}` : `City ${cityCode}`;
    },
    [cityNameByCode],
  );

  const activeCustomers = useMemo(
    () => customers.filter((c) => c.status === 'ACTIVE'),
    [customers],
  );

  const customerOptions = useMemo(
    () =>
      activeCustomers.map((c) => ({
        value: String(c.id),
        label: `${c.code} — ${c.name} (${c.phone})`,
        description: `${formatCityDisplay(c.cityCode)} · ${c.address}`,
      })),
    [activeCustomers, formatCityDisplay],
  );

  const plansById = useMemo(
    () => new Map(plans.map((p) => [p.id, p])),
    [plans],
  );

  const planOptions = useMemo(
    () =>
      plans.map((p) => ({
        value: String(p.id),
        label: `${p.name} — ${formatPlanPriceWithCycle(p.price, p.validityMonths)}`,
        description: `${SERVICE_TYPE_LABELS[p.type]}${p.description ? ` · ${p.description}` : ''}`,
      })),
    [plans],
  );

  const selectedCustomer = useMemo(
    () => activeCustomers.find((c) => String(c.id) === selectedCustomerId) ?? null,
    [activeCustomers, selectedCustomerId],
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => String(p.id) === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );

  const isDialUpPlan = selectedPlan?.type === 'D';

  const parsedCount = Math.max(1, parseInt(connectionCount, 10) || 1);
  const liveEstimate = useMemo(() => {
    if (!selectedPlan) return null;
    return computeBillAmounts({
      connectionType: selectedPlan.type,
      planRentalUsd: selectedPlan.price,
      advancePerConnection: selectedPlan.advancePerConnection,
      connectionCount: parsedCount,
      includeSecurityDeposit: true,
      usageChargesUsd: 0,
      equipmentReplacementUsd: 0,
      previousArrearsUsd: 0,
      adjustmentUsd: 0,
    });
  }, [selectedPlan, parsedCount]);

  const filteredTariffPlans = useMemo<TariffPlanRow[]>(() => {
    const needle = tariffSearch.trim().toLowerCase();
    return plans
      .filter((p) => (tariffTypeFilter === 'ALL' ? true : p.type === tariffTypeFilter))
      .filter((p) => {
        if (!needle) return true;
        return (
          p.name.toLowerCase().includes(needle) ||
          (p.description ?? '').toLowerCase().includes(needle)
        );
      })
      .map((p) => ({ ...p }));
  }, [plans, tariffSearch, tariffTypeFilter]);

  const tariffPagination = useClientPagination(filteredTariffPlans, {
    resetKey: `${tariffTypeFilter}::${tariffSearch.trim().toLowerCase()}`,
  });

  const requestRows = useMemo<RequestRow[]>(
    () => requests.map((req) => ({ ...req })),
    [requests],
  );
  const pagination = useClientPagination(requestRows);

  const openCreateDrawer = () => {
    lastCustomerLookupRef.current = '';
    customerLookupSeqRef.current += 1;
    setCustomerLookupQuery('');
    setSelectedCustomerId('');
    setSelectedPlanId('');
    setSelectedEquipmentId('');
    setConnectionCount('1');
    setHasNexusLandline(false);
    setFieldErrors({});
    setCreateError(null);
    setIsCreateOpen(true);
    void loadCatalogOptions();
  };

  const handleCreateSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (creatingRef.current || creating) return;

    const errors: RequestFieldErrors = {};
    const parsedCustomerId = Number(selectedCustomerId);
    const parsedPlanId = Number(selectedPlanId);
    const trimmedCount = connectionCount.trim();
    const rawCount = /^\d+$/.test(trimmedCount) ? Number(trimmedCount) : NaN;

    if (!selectedCustomerId || !Number.isInteger(parsedCustomerId) || parsedCustomerId < 1) {
      errors.customerId = 'Select an active customer.';
    }
    if (!selectedPlanId || !Number.isInteger(parsedPlanId) || parsedPlanId < 1) {
      errors.planId = 'Select an active service plan.';
    }
    if (!Number.isSafeInteger(rawCount) || rawCount < 1 || rawCount > 10000) {
      errors.connectionCount = 'Connection count must be a whole number between 1 and 10,000.';
    }

    setFieldErrors(errors);
    setCreateError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    setAutoConfirmError(null);
    try {
      let created: RequestView;
      try {
        created = await createRequest({
          customerId: parsedCustomerId,
          planId: parsedPlanId,
          hasNexusLandline: isDialUpPlan ? hasNexusLandline : false,
          connectionCount: rawCount,
          requestedProductId: selectedEquipmentId ? Number(selectedEquipmentId) : null,
        });
      } catch (err) {
        if (!isMountedRef.current) return;
        const serverFields = extractFieldErrors(err);
        setFieldErrors((prev) => ({
          ...prev,
          customerId: serverFields.customerid ?? prev.customerId,
          planId: serverFields.planid ?? prev.planId,
          connectionCount: serverFields.connectioncount ?? prev.connectionCount,
        }));
        setCreateError(extractErrorMessage(err, 'Could not create service order.'));
        return;
      }

      try {
        const order = await confirmRequest(created.id);
        if (!isMountedRef.current) return;
        setIsCreateOpen(false);
        setSelectedCustomerId('');
        setSelectedPlanId('');
        setSelectedEquipmentId('');
        setConnectionCount('1');
        setHasNexusLandline(false);
        setFieldErrors({});
        setCreateError(null);
        setLastConfirmedOrder(order);
        toast({
          body: `Order ${order.code} created for ${created.customerName}. Ready for Stage 1 deposit.`,
        });
        void loadRequests(true);
      } catch (confirmErr) {
        if (!isMountedRef.current) return;
        setIsCreateOpen(false);
        setSelectedCustomerId('');
        setSelectedPlanId('');
        setSelectedEquipmentId('');
        setConnectionCount('1');
        setHasNexusLandline(false);
        setFieldErrors({});
        setCreateError(null);
        setLastConfirmedOrder(null);
        setAutoConfirmError(
          `Request #${created.id} for ${created.customerName} was saved, but automatic order confirmation failed (${extractErrorMessage(confirmErr, 'unexpected error')}). Please confirm it from the pending table below.`,
        );
        pagination.focusItem((item) => item.id === created.id);
        void loadRequests(true);
      }
    } finally {
      creatingRef.current = false;
      if (isMountedRef.current) {
        setCreating(false);
      }
    }
  };

  const handleConfirmOrder = async () => {
    if (!confirmTarget || confirmingRef.current || confirmingId !== null) return;
    confirmingRef.current = true;
    const targetId = confirmTarget.id;
    setConfirmingId(targetId);
    setConfirmError(null);
    try {
      const order = await confirmRequest(targetId);
      if (!isMountedRef.current) return;
      setConfirmTarget(null);
      setAutoConfirmError(null);
      setLastConfirmedOrder(order);
      toast({
        body: `Confirmed order ${order.code}. Ready for Stage 1 deposit.`,
      });
      confirmingRef.current = false;
      setConfirmingId(null);
      void loadRequests(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setConfirmError(extractErrorMessage(err, 'Could not confirm service request.'));
    } finally {
      confirmingRef.current = false;
      if (isMountedRef.current) {
        setConfirmingId(null);
      }
    }
  };

  const columns: TableColumn<RequestRow>[] = [
    {
      key: 'id',
      header: 'Request',
      width: pixel(95),
      renderCell: (row) => <Code>{`#${row.id}`}</Code>,
    },
    {
      key: 'customerName',
      header: 'Customer & Site',
      width: proportional(2, { minWidth: 200 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.customerName}</Text>
          <Text type="supporting">
            {formatCityDisplay(row.cityCode)} · {row.address}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'planName',
      header: 'Service Plan & Lines',
      width: proportional(1.4, { minWidth: 165 }),
      renderCell: (row) => (
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{row.planName}</Text>
            <ServiceTypeToken type={row.type} />
          </HStack>
          {row.connectionCount && row.connectionCount > 1 ? (
            <Token size="sm" color="purple" label={`${row.connectionCount} lines (Bulk)`} />
          ) : (
            <Text type="supporting">1 line</Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'hasNexusLandline',
      header: 'Dial-Up Landline',
      width: pixel(150),
      renderCell: (row) => (
        <Text type="body">
          {row.type === 'D'
            ? row.hasNexusLandline
              ? 'Existing Landline'
              : 'Needs Landline'
            : 'Not Applicable'}
        </Text>
      ),
    },
    {
      key: 'price',
      header: 'Cycle Rate',
      width: pixel(120),
      align: 'end',
      renderCell: (row) => (
        <Text weight="semibold">
          {formatPlanPriceWithCycle(row.price, plansById.get(row.planId)?.validityMonths)}
        </Text>
      ),
    },
    {
      key: 'createdAt',
      header: 'Submitted',
      width: pixel(165),
      renderCell: (row) => <Timestamp value={row.createdAt} format="date_time" />,
    },
    {
      key: 'actions',
      header: 'Action',
      width: pixel(80),
      align: 'end',
      renderCell: (row) => (
        <ActionIconButton
          action="confirm"
          variant="primary"
          label="Confirm Order"
          isLoading={confirmingId === row.id}
          isDisabled={confirmingId !== null}
          onClick={() => {
            setConfirmError(null);
            setConfirmTarget(row);
          }}
        />
      ),
    },
  ];

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <Badge variant="neutral" label={`${requests.length} awaiting confirmation`} />

          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              variant="secondary"
              label="View Tariff Plans"
              onClick={() => setIsTariffsOpen(true)}
            />
            <Button
              variant="primary"
              label="Create Order"
              onClick={openCreateDrawer}
            />
          </HStack>
        </HStack>

        {lastConfirmedOrder ? (
          <Banner
            status="success"
            container="card"
            collapsible={false}
            isDismissable
            onDismiss={() => setLastConfirmedOrder(null)}
            title={`Order ${lastConfirmedOrder.code} Confirmed`}
            description={`Pending order for ${lastConfirmedOrder.request.customerName} (${lastConfirmedOrder.request.planName}) is ready for Stage 1 deposit.`}
            endContent={
              <HStack gap={2} vAlign="center">
                <CopyableId value={lastConfirmedOrder.code} label="Order ID" />
                <Button
                  size="sm"
                  variant="secondary"
                  label="View in Orders"
                  onClick={() => navigate(RoutePath.RETAIL_ORDERS)}
                />
              </HStack>
            }
          />
        ) : null}

        {autoConfirmError ? (
          <Banner
            status="warning"
            container="card"
            collapsible={false}
            isDismissable
            onDismiss={() => setAutoConfirmError(null)}
            title="Order confirmation pending"
            description={autoConfirmError}
          />
        ) : null}

        <ApiErrorBanner
          title="Connection requests error"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />

        {loading && requests.length === 0 ? (
          <Center padding={8}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading pending requests..." />
              <Text type="supporting">Loading unconfirmed connection requests...</Text>
            </VStack>
          </Center>
        ) : (
          <>
            <Table<RequestRow>
              aria-label="Pending Customer Requests"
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
                  title="No pending customer requests"
                  description="Online customer requests appear here for confirmation. Walk-in orders created here are confirmed immediately."
                  icon={<Icon icon="info" />}
                  actions={
                    <Button
                      variant="primary"
                      label="Create Order"
                      onClick={openCreateDrawer}
                    />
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
              label="Connection requests pagination"
            />
          </>
        )}
      </VStack>

      <Drawer
        isOpen={isCreateOpen}
        onOpenChange={(open) => {
          if (!creating) setIsCreateOpen(open);
        }}
        side="end"
        width={520}
        purpose="form"
        label="Create Service Order"
      >
        <Layout
          header={
            <DrawerHeader
              title="Create Service Order"
              subtitle="Create and confirm a walk-in order for an active subscriber in one step."
              onOpenChange={(open) => {
                if (!creating) setIsCreateOpen(open);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                {catalogLoaded && activeCustomers.length === 0 ? (
                  <Banner
                    status="warning"
                    container="card"
                    collapsible={false}
                    title="No active customers available"
                    description="Register an active customer (or reactivate a suspended profile) before creating an order."
                    endContent={
                      <Button
                        size="sm"
                        variant="secondary"
                        label="Go to Customers"
                        onClick={() => {
                          setIsCreateOpen(false);
                          navigate(RoutePath.RETAIL_CUSTOMERS);
                        }}
                      />
                    }
                  />
                ) : null}

                {catalogLoaded && plans.length === 0 ? (
                  <Banner
                    status="warning"
                    container="card"
                    collapsible={false}
                    title="No active service plans available"
                    description="An Admin must activate at least one Dial-Up, Broadband, or Landline plan before orders can be created."
                  />
                ) : null}

                <ApiErrorBanner
                  title="Could not create service order"
                  error={createError}
                  onDismiss={() => setCreateError(null)}
                />

                <form id="create-request-form" onSubmit={(e) => void handleCreateSubmit(e)}>
                  <FormLayout>
                    <TextInput
                      type="search"
                      label="Search Customer"
                      placeholder="Name, phone, or CUS code..."
                      startIcon={<Icon icon="search" />}
                      hasClear
                      value={customerLookupQuery}
                      onChange={setCustomerLookupQuery}
                    />

                    <Selector
                      label="Customer"
                      placeholder="Select active customer..."
                      hasSearch
                      searchPlaceholder="Search CUS code, name, or phone..."
                      emptyText="No active customers found"
                      isRequired
                      options={customerOptions}
                      value={selectedCustomerId}
                      onChange={(value) => {
                        setSelectedCustomerId(value);
                        setFieldErrors((prev) => ({ ...prev, customerId: undefined }));
                      }}
                      status={
                        fieldErrors.customerId
                          ? { type: 'error', message: fieldErrors.customerId }
                          : undefined
                      }
                    />

                    <Selector
                      label="Service Plan"
                      placeholder="Select service plan..."
                      hasSearch
                      searchPlaceholder="Search plan..."
                      emptyText="No active plans available"
                      isRequired
                      options={planOptions}
                      value={selectedPlanId}
                      onChange={(value) => {
                        setSelectedPlanId(value);
                        setFieldErrors((prev) => ({ ...prev, planId: undefined }));
                        const nextPlan = plans.find((p) => String(p.id) === value);
                        if (nextPlan?.type !== 'D') {
                          setHasNexusLandline(false);
                        }
                      }}
                      status={
                        fieldErrors.planId
                          ? { type: 'error', message: fieldErrors.planId }
                          : undefined
                      }
                    />

                    <CheckboxInput
                      label="Existing Nexus landline (Dial-Up only)"
                      value={isDialUpPlan ? hasNexusLandline : false}
                      isDisabled={!isDialUpPlan}
                      onChange={(checked) => setHasNexusLandline(checked)}
                    />

                    <TextInput
                      label="Connections (Lines)"
                      placeholder="1"
                      inputMode="numeric"
                      value={connectionCount}
                      onChange={(value) => {
                        setConnectionCount(value);
                        setFieldErrors((prev) => ({ ...prev, connectionCount: undefined }));
                      }}
                      description="Bulk deposit waiver: 10–14 (25%), 15–24 (50%), 25–50 (75%), 51+ (100%)."
                      status={
                        fieldErrors.connectionCount
                          ? { type: 'error', message: fieldErrors.connectionCount }
                          : undefined
                      }
                    />

                    <Selector
                      label="Equipment (Optional)"
                      placeholder="None"
                      options={[
                        { value: '', label: 'None' },
                        ...equipmentOptions.map((eq) => ({
                          value: String(eq.id),
                          label: `${eq.name} (${formatUsd(eq.replacementPrice)})`,
                        })),
                      ]}
                      value={selectedEquipmentId}
                      onChange={setSelectedEquipmentId}
                    />
                  </FormLayout>
                </form>

                {selectedCustomer || selectedPlan ? (
                  <Card variant="muted" padding={4}>
                    <MetadataList
                      columns={2}
                      title={<Heading level={4}>Order Snapshot Preview</Heading>}
                    >
                      <MetadataListItem label="Subscriber">
                        {selectedCustomer
                          ? `${selectedCustomer.code} · ${selectedCustomer.name}`
                          : 'Not selected'}
                      </MetadataListItem>
                      <MetadataListItem label="Territory City">
                        {selectedCustomer
                          ? formatCityDisplay(selectedCustomer.cityCode)
                          : '—'}
                      </MetadataListItem>
                      <MetadataListItem label="Installation Address">
                        {selectedCustomer ? selectedCustomer.address : '—'}
                      </MetadataListItem>
                      <MetadataListItem label="Selected Plan">
                        {selectedPlan ? (
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Text weight="semibold">{selectedPlan.name}</Text>
                            <ServiceTypeToken type={selectedPlan.type} />
                          </HStack>
                        ) : (
                          'Not selected'
                        )}
                      </MetadataListItem>
                      <MetadataListItem label="Cycle Tariff">
                        {selectedPlan
                          ? formatPlanPriceWithCycle(selectedPlan.price, selectedPlan.validityMonths)
                          : '—'}
                      </MetadataListItem>
                      <MetadataListItem label="Connections">
                        <Text weight="medium">
                          {parsedCount > 1 ? `${parsedCount} lines (Bulk Order)` : '1 line'}
                        </Text>
                      </MetadataListItem>
                      <MetadataListItem label="Landline Scope">
                        {selectedPlan?.type === 'D'
                          ? hasNexusLandline
                            ? 'Existing Nexus landline (Internet check only)'
                            : 'No existing landline (Landline + Internet check)'
                          : 'Not required'}
                      </MetadataListItem>
                    </MetadataList>
                  </Card>
                ) : null}

                {liveEstimate && selectedPlan ? (
                  <Card variant="muted" padding={4}>
                    <VStack gap={3}>
                      <HStack hAlign="between" vAlign="center">
                        <Heading level={4}>Deposit & Service Charge Estimate</Heading>
                        {liveEstimate.discountPercent > 0 ? (
                          <Token
                            size="sm"
                            color="purple"
                            label={`${liveEstimate.discountPercent}% Deposit Discount (${parsedCount} lines)`}
                          />
                        ) : (
                          <Token size="sm" color="gray" label="Standard Deposit" />
                        )}
                      </HStack>
                      <MetadataList columns={2}>
                        <MetadataListItem label="Gross Plan Rental">
                          {formatUsd(liveEstimate.rentalTotalUsd)}
                        </MetadataListItem>
                        <MetadataListItem label="Security Deposit">
                          {formatUsd(liveEstimate.securityDepositGrossUsd)}
                        </MetadataListItem>
                        <MetadataListItem label="Security Deposit Discount">
                          <Text weight="semibold">
                            {liveEstimate.discountPercent > 0
                              ? `${liveEstimate.discountPercent}% (-${formatUsd(liveEstimate.bulkDiscountAmountUsd)})`
                              : '$0.00 (0%)'}
                          </Text>
                        </MetadataListItem>
                        <MetadataListItem label="Service Tax (12.24%)">
                          {formatUsd(liveEstimate.serviceTaxUsd)}
                        </MetadataListItem>
                        <MetadataListItem label="Deposit to collect separately">
                          <Text>{formatUsd(liveEstimate.netDepositUsd)}</Text>
                        </MetadataListItem>
                        <MetadataListItem label="Estimated service invoice">
                          <Text>{formatUsd(liveEstimate.serviceInvoiceTotalUsd)}</Text>
                        </MetadataListItem>
                        <MetadataListItem label="Optional advance quote (prepayment)">
                          {liveEstimate.advanceQuote.configured ? formatUsd(liveEstimate.advanceQuote.quotedAmount) : 'Policy not configured'}
                        </MetadataListItem>
                        <MetadataListItem label="Combined estimate across separate charges">
                          <Text weight="bold">{formatUsd(liveEstimate.totalEstimatedUsd)}</Text>
                        </MetadataListItem>
                      </MetadataList>
                      <Text type="supporting">Advance changes payment timing. Only money actually received can settle a service invoice; the quoted advance is not an extra charge in this total.</Text>
                    </VStack>
                  </Card>
                ) : null}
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
                  form="create-request-form"
                  variant="primary"
                  label="Create Order"
                  isLoading={creating}
                  isDisabled={
                    creating ||
                    (catalogLoaded && (activeCustomers.length === 0 || plans.length === 0))
                  }
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      <Dialog
        isOpen={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open && confirmingId === null) {
            setConfirmTarget(null);
            setConfirmError(null);
          }
        }}
        purpose="info"
        width={520}
      >
        <Layout
          header={
            <DialogHeader
              title={
                confirmTarget
                  ? `Confirm Request #${confirmTarget.id}`
                  : 'Confirm Service Request'
              }
              subtitle="Generate an Order ID and move to Stage 1 deposit."
              onOpenChange={(open) => {
                if (!open && confirmingId === null) {
                  setConfirmTarget(null);
                  setConfirmError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Confirmation error"
                  error={confirmError}
                  onDismiss={() => setConfirmError(null)}
                />

                {confirmTarget ? (
                  <Card variant="muted" padding={4}>
                    <MetadataList columns={2}>
                      <MetadataListItem label="Customer">
                        {confirmTarget.customerName}
                      </MetadataListItem>
                      <MetadataListItem label="Service Plan">
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text weight="semibold">{confirmTarget.planName}</Text>
                          <ServiceTypeToken type={confirmTarget.type} />
                        </HStack>
                      </MetadataListItem>
                      <MetadataListItem label="City">
                        {formatCityDisplay(confirmTarget.cityCode)}
                      </MetadataListItem>
                      <MetadataListItem label="Rate">
                        {formatPlanPriceWithCycle(
                          confirmTarget.price,
                          plansById.get(confirmTarget.planId)?.validityMonths,
                        )}
                      </MetadataListItem>
                      <MetadataListItem label="Address">
                        {confirmTarget.address}
                      </MetadataListItem>
                      <MetadataListItem label="Lines">
                        {`${confirmTarget.connectionCount ?? 1} ${(confirmTarget.connectionCount ?? 1) > 1 ? 'lines' : 'line'}`}
                      </MetadataListItem>
                      {confirmTarget.requestedProductName && (
                        <MetadataListItem label="Equipment">
                          {confirmTarget.requestedProductName}
                        </MetadataListItem>
                      )}
                    </MetadataList>
                  </Card>
                ) : null}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="ghost"
                  label="Cancel"
                  isDisabled={confirmingId !== null}
                  onClick={() => {
                    setConfirmTarget(null);
                    setConfirmError(null);
                  }}
                />
                <Button
                  variant="primary"
                  label="Confirm Order"
                  isLoading={confirmingId !== null}
                  isDisabled={confirmingId !== null}
                  onClick={() => void handleConfirmOrder()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Drawer
        isOpen={isTariffsOpen}
        onOpenChange={setIsTariffsOpen}
        side="end"
        width={720}
        label="Service Tariff Plans"
      >
        <Layout
          header={
            <DrawerHeader
              title="Active Service Tariff Plans"
              subtitle="Read-only reference for Dial-Up, Broadband, and Landline rates, cycles, and deposits."
              onOpenChange={setIsTariffsOpen}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <Card variant="muted" padding={3}>
                  <VStack gap={1}>
                    <Text weight="semibold">Refundable Security Deposits & Bulk Waivers</Text>
                    <Text type="supporting">
                      {`Broadband ${formatUsd(SECURITY_DEPOSIT_USD.B)} · Dial-Up ${formatUsd(SECURITY_DEPOSIT_USD.D)} · Landline ${formatUsd(SECURITY_DEPOSIT_USD.T)}.`}
                    </Text>
                    <Text type="supporting">
                      Security deposit discounts per order: 10–14 lines (25%), 15–24 lines (50%), 25–50 lines (75%), 51+ lines (100%). Plan rental and usage charges remain payable in full.
                    </Text>
                  </VStack>
                </Card>

                <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
                  <SegmentedControl
                    size="sm"
                    label="Filter tariff plans by type"
                    value={tariffTypeFilter}
                    onChange={(val) => setTariffTypeFilter(val as TariffTypeFilter)}
                  >
                    <SegmentedControlItem value="ALL" label="All" />
                    <SegmentedControlItem value="D" label="Dial-Up" />
                    <SegmentedControlItem value="B" label="Broadband" />
                    <SegmentedControlItem value="T" label="Landline" />
                  </SegmentedControl>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <TextInput
                      type="search"
                      label="Search tariff plans"
                      isLabelHidden
                      placeholder="Search plan name or specs..."
                      startIcon={<Icon icon="search" />}
                      hasClear
                      width={220}
                      value={tariffSearch}
                      onChange={setTariffSearch}
                    />
                    <Badge variant="neutral" label={`${filteredTariffPlans.length} plans`} />
                  </HStack>
                </HStack>

                <Table<TariffPlanRow>
                  aria-label="Retail Tariff Plans Reference"
                  density="compact"
                  dividers="rows"
                  hasHover
                  idKey="id"
                  data={tariffPagination.paginatedItems}
                  rowIndexStart={tariffPagination.rowIndexStart}
                  rowCount={tariffPagination.totalItems}
                  columns={[
                    {
                      key: 'name',
                      header: 'Plan',
                      width: proportional(1.6, { minWidth: 165 }),
                      renderCell: (row) => (
                        <VStack gap={0.5}>
                          <Text weight="semibold">{row.name}</Text>
                          <Text type="supporting" maxLines={2}>
                            {row.description || '—'}
                          </Text>
                        </VStack>
                      ),
                    },
                    {
                      key: 'type',
                      header: 'Type',
                      width: pixel(120),
                      renderCell: (row) => <ServiceTypeToken type={row.type} />,
                    },
                    {
                      key: 'validityMonths',
                      header: 'Cycle',
                      width: pixel(125),
                      renderCell: (row) => (
                        <Text type="supporting">{formatPlanCycleLabel(row.validityMonths)}</Text>
                      ),
                    },
                    {
                      key: 'price',
                      header: 'Cycle Rate',
                      width: pixel(110),
                      align: 'end',
                      renderCell: (row) => (
                        <Text weight="semibold" hasTabularNumbers>
                          {formatPlanPriceWithCycle(row.price, row.validityMonths)}
                        </Text>
                      ),
                    },
                    {
                      key: 'specs',
                      header: 'Specs / Call Tariffs',
                      width: proportional(1.2, { minWidth: 150 }),
                      renderCell: (row) => {
                        if (row.type === 'T') {
                          return (
                            <Text type="supporting">
                              {`Local ${formatUsd(row.localCallRate ?? 0)} · STD ${formatUsd(row.stdCallRate ?? 0)} · Msg ${formatUsd(row.mobileMsgRate ?? 0)}`}
                            </Text>
                          );
                        }
                        const parts: string[] = [];
                        if (row.hoursAllowance != null) parts.push(`${row.hoursAllowance} hrs`);
                        if (row.speedKbps != null) parts.push(`${row.speedKbps} Kbps`);
                        return (
                          <Text type="supporting">
                            {parts.length > 0 ? parts.join(' · ') : '—'}
                          </Text>
                        );
                      },
                    },
                  ]}
                  emptyState={
                    <EmptyState
                      title="No active plans match"
                      description="Try clearing the search query or switching to All service types."
                      icon={<Icon icon="info" />}
                      isCompact
                    />
                  }
                />
                <TablePaginationFooter
                  page={tariffPagination.page}
                  pageSize={tariffPagination.pageSize}
                  totalItems={tariffPagination.totalItems}
                  onPageChange={tariffPagination.setPage}
                  onPageSizeChange={tariffPagination.setPageSize}
                  label="Tariff plans pagination"
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end">
                <Button
                  variant="secondary"
                  label="Close"
                  onClick={() => setIsTariffsOpen(false)}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>
    </Card>
  );
}
