/**
 * Walk-in service order creation drawer and read-only tariff plan reference drawer for Retail Orders.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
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
import { pixel, proportional, Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import {
  PortalCredentialsBanner,
  type IssuedPortalCredentials,
} from '../../components/PortalCredentialsBanner';
import { ApiErrorBanner, formatUsd, ServiceTypeToken } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import {
  computeBillAmounts,
  formatPlanCycleLabel,
  formatPlanPriceWithCycle,
  SECURITY_DEPOSIT_USD,
} from '../../data/tariffs';
import { useClientPagination } from '../../hooks/useClientPagination';
import { getCities, getPlans } from '../../services/catalogApi';
import {
  createCustomer,
  createWalkInOrder,
  getCustomers,
} from '../../services/operationsApi';
import { getPublicEquipment } from '../../services/publicApi';
import type {
  CityView,
  CustomerView,
  OrderView,
  PlanView,
  PublicEquipmentOption,
  ServiceTypeCode,
} from '../../types/nexus';
import {
  CITY_CODE_REGEX,
  CUSTOMER_TYPE_OPTIONS,
  extractErrorMessage,
  extractFieldErrors,
  PHONE_REGEX,
  SERVICE_TYPE_LABELS,
} from './retailTypes';

interface RequestFieldErrors {
  customerId?: string;
  newName?: string;
  newPhone?: string;
  newCityCode?: string;
  newAddress?: string;
  newCustomerType?: string;
  planId?: string;
  connectionCount?: string;
  equipmentId?: string;
}

type CustomerIntakeMode = 'existing' | 'new';
type TariffPlanRow = PlanView & Record<string, unknown>;
type TariffTypeFilter = 'ALL' | ServiceTypeCode;

export interface CreateServiceOrderDrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onCredentialsIssued?: (credentials: IssuedPortalCredentials) => void;
  onOrderCreated: (order: OrderView, credentials: IssuedPortalCredentials | null) => void;
}

export function CreateServiceOrderDrawer({
  isOpen,
  onOpenChange,
  onCredentialsIssued,
  onOrderCreated,
}: CreateServiceOrderDrawerProps): JSX.Element {
  const toast = useToast();

  const [customers, setCustomers] = useState<CustomerView[]>([]);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [cities, setCities] = useState<CityView[]>([]);
  const [equipmentOptions, setEquipmentOptions] = useState<PublicEquipmentOption[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [customerMode, setCustomerMode] = useState<CustomerIntakeMode>('existing');
  const [customerLookupQuery, setCustomerLookupQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [newCustomerCityCode, setNewCustomerCityCode] = useState('');
  const [newCustomerAddress, setNewCustomerAddress] = useState('');
  const [newCustomerType, setNewCustomerType] = useState('Individual');
  const [drawerCredentials, setDrawerCredentials] = useState<IssuedPortalCredentials | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState('');
  const [connectionCount, setConnectionCount] = useState('1');
  const [hasNexusLandline, setHasNexusLandline] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<RequestFieldErrors>({});
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const isMountedRef = useRef(true);
  const catalogSeqRef = useRef(0);
  const customerLookupSeqRef = useRef(0);
  const lastCustomerLookupRef = useRef('');
  const creatingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadCatalogOptions = useCallback(async (preserveCustomer?: CustomerView | null) => {
    if (!isMountedRef.current) return;
    const seq = ++catalogSeqRef.current;
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const [customerList, planList, cityList, equipList] = await Promise.all([
        getCustomers(),
        getPlans(),
        getCities(),
        getPublicEquipment(),
      ]);
      if (!isMountedRef.current || seq !== catalogSeqRef.current) return;
      const mergedCustomers = preserveCustomer
        ? [preserveCustomer, ...customerList.filter((c) => c.id !== preserveCustomer.id)]
        : customerList;
      setCustomers(mergedCustomers);
      setPlans(planList.filter((p) => p.active));
      setCities(cityList);
      setNewCustomerCityCode((prev) => prev || cityList[0]?.code || '');
      setEquipmentOptions(equipList);
      setCatalogLoaded(true);
    } catch (err) {
      if (!isMountedRef.current || seq !== catalogSeqRef.current) return;
      setCatalogError(
        extractErrorMessage(
          err,
          'Could not load customers, plans, cities, or router inventory. Retry to continue.',
        ),
      );
      setCatalogLoaded(true);
    } finally {
      if (isMountedRef.current && seq === catalogSeqRef.current) {
        setCatalogLoading(false);
      }
    }
  }, []);

  const resetCreateForm = useCallback((defaultCityCode = '') => {
    setCustomerMode('existing');
    setCustomerLookupQuery('');
    setSelectedCustomerId('');
    setNewCustomerName('');
    setNewCustomerPhone('');
    setNewCustomerCityCode(defaultCityCode);
    setNewCustomerAddress('');
    setNewCustomerType('Individual');
    setDrawerCredentials(null);
    setSelectedPlanId('');
    setSelectedEquipmentId('');
    setConnectionCount('1');
    setHasNexusLandline(false);
    setFieldErrors({});
    setCreateError(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    lastCustomerLookupRef.current = '';
    customerLookupSeqRef.current += 1;
    resetCreateForm(cities[0]?.code ?? '');
    void loadCatalogOptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || customerMode !== 'existing') return;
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
  }, [customerLookupQuery, customerMode, isOpen]);

  const cityNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const city of cities) {
      map.set(city.code, city.name);
    }
    return map;
  }, [cities]);

  const cityCodeSet = useMemo(() => new Set(cities.map((c) => c.code)), [cities]);

  const cityOptions = useMemo(
    () =>
      cities.map((c) => ({
        value: c.code,
        label: `${c.code} — ${c.name}`,
      })),
    [cities],
  );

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

  const selectedEquipment = useMemo(
    () => equipmentOptions.find((eq) => String(eq.id) === selectedEquipmentId) ?? null,
    [equipmentOptions, selectedEquipmentId],
  );

  const hasInStockEquipment = useMemo(
    () => equipmentOptions.some((eq) => eq.inStock),
    [equipmentOptions],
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

  const handleCreateSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (creatingRef.current || creating) return;

    const errors: RequestFieldErrors = {};
    const parsedCustomerId = Number(selectedCustomerId);
    const parsedPlanId = Number(selectedPlanId);
    const trimmedCount = connectionCount.trim();
    const rawCount = /^\d+$/.test(trimmedCount) ? Number(trimmedCount) : NaN;

    const trimmedNewName = newCustomerName.trim();
    const trimmedNewPhone = newCustomerPhone.trim();
    const trimmedNewCityCode = newCustomerCityCode.trim();
    const trimmedNewAddress = newCustomerAddress.trim();
    const trimmedNewType = newCustomerType.trim();

    if (customerMode === 'existing') {
      if (!selectedCustomerId || !Number.isInteger(parsedCustomerId) || parsedCustomerId < 1) {
        errors.customerId = 'Select an active customer.';
      }
    } else {
      if (!trimmedNewName) {
        errors.newName = 'Customer name is required.';
      } else if (trimmedNewName.length > 120) {
        errors.newName = 'Customer name must be 120 characters or fewer.';
      }

      if (!trimmedNewPhone) {
        errors.newPhone = 'Phone number is required.';
      } else if (!PHONE_REGEX.test(trimmedNewPhone)) {
        errors.newPhone = 'Enter 7–15 digits with an optional leading + (no spaces or hyphens).';
      }

      if (!trimmedNewCityCode) {
        errors.newCityCode = 'Select a territory city.';
      } else if (!CITY_CODE_REGEX.test(trimmedNewCityCode)) {
        errors.newCityCode = 'City code must be a 3-digit numeric code.';
      } else if (cityCodeSet.size > 0 && !cityCodeSet.has(trimmedNewCityCode)) {
        errors.newCityCode = 'Select an existing city from the territory list.';
      }

      if (!trimmedNewAddress) {
        errors.newAddress = 'Installation address is required.';
      } else if (trimmedNewAddress.length > 240) {
        errors.newAddress = 'Installation address must be 240 characters or fewer.';
      }

      if (!trimmedNewType) {
        errors.newCustomerType = 'Select a customer type.';
      } else if (trimmedNewType.length > 40) {
        errors.newCustomerType = 'Customer type must be 40 characters or fewer.';
      }
    }

    const parsedEquipmentId = Number(selectedEquipmentId);
    const chosenEquipment = equipmentOptions.find((eq) => eq.id === parsedEquipmentId) ?? null;
    if (!selectedPlanId || !Number.isInteger(parsedPlanId) || parsedPlanId < 1) {
      errors.planId = 'Select an active service plan.';
    }
    if (!Number.isSafeInteger(rawCount) || rawCount < 1 || rawCount > 10000) {
      errors.connectionCount =
        'Connections / equipment quantity must be a whole number between 1 and 10,000.';
    }
    if (
      !selectedEquipmentId ||
      !Number.isInteger(parsedEquipmentId) ||
      parsedEquipmentId < 1 ||
      !chosenEquipment
    ) {
      errors.equipmentId = 'Select a router / equipment from inventory.';
    } else if (!chosenEquipment.inStock) {
      errors.equipmentId = 'Selected router is currently out of stock. Choose an in-stock router.';
    }

    setFieldErrors(errors);
    setCreateError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    try {
      let resolvedCustomerId = parsedCustomerId;
      let newlyCreatedCustomer: CustomerView | null = null;
      let newlyIssuedCredentials: IssuedPortalCredentials | null = null;

      if (customerMode === 'new') {
        try {
          newlyCreatedCustomer = await createCustomer({
            name: trimmedNewName,
            phone: trimmedNewPhone,
            cityCode: trimmedNewCityCode,
            address: trimmedNewAddress,
            customerType: trimmedNewType || 'Individual',
            status: 'ACTIVE',
            createPortalLogin: true,
          });
        } catch (err) {
          if (!isMountedRef.current) return;
          const serverFields = extractFieldErrors(err);
          const errorMessage = extractErrorMessage(err, 'Could not create customer profile.');
          const duplicatePhoneHint = errorMessage.toLowerCase().includes('phone number')
            ? errorMessage
            : undefined;
          setFieldErrors((prev) => ({
            ...prev,
            newName: serverFields.name ?? prev.newName,
            newPhone: serverFields.phone ?? duplicatePhoneHint ?? prev.newPhone,
            newCityCode: serverFields.citycode ?? prev.newCityCode,
            newAddress: serverFields.address ?? prev.newAddress,
            newCustomerType: serverFields.customertype ?? prev.newCustomerType,
          }));
          setCreateError(errorMessage);
          return;
        }

        if (!isMountedRef.current) return;
        resolvedCustomerId = newlyCreatedCustomer.id;
        setCustomers((prev) => [
          newlyCreatedCustomer!,
          ...prev.filter((c) => c.id !== newlyCreatedCustomer!.id),
        ]);
        if (newlyCreatedCustomer.portalUsername && newlyCreatedCustomer.temporaryPassword) {
          newlyIssuedCredentials = {
            customerCode: newlyCreatedCustomer.code,
            customerName: newlyCreatedCustomer.name,
            username: newlyCreatedCustomer.portalUsername,
            temporaryPassword: newlyCreatedCustomer.temporaryPassword,
          };
          setDrawerCredentials(newlyIssuedCredentials);
          onCredentialsIssued?.(newlyIssuedCredentials);
        }
      }

      let order: OrderView;
      try {
        order = await createWalkInOrder({
          customerId: resolvedCustomerId,
          planId: parsedPlanId,
          hasNexusLandline: isDialUpPlan ? hasNexusLandline : false,
          connectionCount: rawCount,
          requestedProductId: selectedEquipmentId ? Number(selectedEquipmentId) : null,
        });
      } catch (err) {
        if (!isMountedRef.current) return;
        const serverFields = extractFieldErrors(err);
        const errorMessage = extractErrorMessage(err, 'Could not create service order.');
        setFieldErrors((prev) => ({
          ...prev,
          customerId: serverFields.customerid ?? prev.customerId,
          planId: serverFields.planid ?? prev.planId,
          connectionCount: serverFields.connectioncount ?? prev.connectionCount,
          equipmentId: serverFields.requestedproductid ?? prev.equipmentId,
        }));
        if (newlyCreatedCustomer) {
          lastCustomerLookupRef.current = '';
          customerLookupSeqRef.current += 1;
          setCustomerLookupQuery('');
          setCustomerMode('existing');
          setSelectedCustomerId(String(newlyCreatedCustomer.id));
          setNewCustomerName('');
          setNewCustomerPhone('');
          setNewCustomerAddress('');
          setNewCustomerType('Individual');
          setCreateError(
            `Customer ${newlyCreatedCustomer.code} (${newlyCreatedCustomer.name}) was created and selected under Existing Customer, but creating the service order failed (${errorMessage}). Retry below without creating a duplicate customer.`,
          );
        } else {
          setCreateError(errorMessage);
        }
        void loadCatalogOptions(newlyCreatedCustomer);
        return;
      }

      if (!isMountedRef.current) return;
      const finalCredentials = newlyIssuedCredentials ?? drawerCredentials;
      onOpenChange(false);
      resetCreateForm(cities[0]?.code ?? '');
      toast({
        body: finalCredentials
          ? `Order ${order.code} created for ${order.request.customerName} with login @${finalCredentials.username}.`
          : `Order ${order.code} created for ${order.request.customerName}. Ready for Stage 1 deposit.`,
      });
      onOrderCreated(order, finalCredentials);
    } finally {
      creatingRef.current = false;
      if (isMountedRef.current) {
        setCreating(false);
      }
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!creating) onOpenChange(open);
      }}
      side="end"
      width={540}
      purpose="form"
      label="Create Service Order"
    >
      <Layout
        header={
          <DrawerHeader
            title="Create Service Order"
            subtitle="Place a walk-in order for an existing or new subscriber directly into Stage 1."
            onOpenChange={(open) => {
              if (!creating) onOpenChange(open);
            }}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              <SegmentedControl
                label="Subscriber intake mode"
                value={customerMode}
                isDisabled={creating}
                onChange={(value) => {
                  const nextMode = value as CustomerIntakeMode;
                  setCustomerMode(nextMode);
                  setFieldErrors({});
                  setCreateError(null);
                  if (nextMode === 'new' && !newCustomerCityCode && cities.length > 0) {
                    setNewCustomerCityCode(cities[0].code);
                  }
                }}
              >
                <SegmentedControlItem value="existing" label="Existing Customer" />
                <SegmentedControlItem value="new" label="New Customer" />
              </SegmentedControl>

              <PortalCredentialsBanner
                credentials={drawerCredentials}
                onDismiss={() => setDrawerCredentials(null)}
              />

              {catalogError ? (
                <Banner
                  status="error"
                  container="card"
                  collapsible={false}
                  title="Could not load order catalog & router inventory"
                  description={catalogError}
                  endContent={
                    <Button
                      size="sm"
                      variant="secondary"
                      label="Retry"
                      isLoading={catalogLoading}
                      isDisabled={catalogLoading || creating}
                      onClick={() => void loadCatalogOptions()}
                    />
                  }
                />
              ) : null}

              {catalogLoaded && !catalogError && !catalogLoading && customerMode === 'existing' && activeCustomers.length === 0 ? (
                <Banner
                  status="warning"
                  container="card"
                  collapsible={false}
                  title="No active customers available"
                  description="Switch to New Customer above to register a walk-in subscriber right here, or reactivate a suspended profile in Customers."
                  endContent={
                    <Button
                      size="sm"
                      variant="secondary"
                      label="New Customer"
                      onClick={() => {
                        setCustomerMode('new');
                        if (!newCustomerCityCode && cities.length > 0) {
                          setNewCustomerCityCode(cities[0].code);
                        }
                      }}
                    />
                  }
                />
              ) : null}

              {catalogLoaded && !catalogError && !catalogLoading && customerMode === 'new' && cities.length === 0 ? (
                <Banner
                  status="warning"
                  container="card"
                  collapsible={false}
                  title="No territory cities available"
                  description="An Admin must register at least one 3-digit city code before new customers can be created."
                />
              ) : null}

              {catalogLoaded && !catalogError && !catalogLoading && plans.length === 0 ? (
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

              <form id="create-retail-order-form" onSubmit={(e) => void handleCreateSubmit(e)}>
                <FormLayout>
                  {customerMode === 'existing' ? (
                    <>
                      <TextInput
                        type="search"
                        label="Search Customer"
                        placeholder="Name, phone, or CUS code..."
                        startIcon={<Icon icon="search" />}
                        hasClear
                        isDisabled={creating}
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
                        isDisabled={creating}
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
                    </>
                  ) : (
                    <>
                      <TextInput
                        label="Full Name or Company Name"
                        placeholder="e.g. Nguyen Minh Anh"
                        isRequired
                        isDisabled={creating}
                        value={newCustomerName}
                        onChange={(value) => {
                          setNewCustomerName(value);
                          setFieldErrors((prev) => ({ ...prev, newName: undefined }));
                        }}
                        status={
                          fieldErrors.newName
                            ? { type: 'error', message: fieldErrors.newName }
                            : newCustomerName.trim().length > 120
                              ? {
                                  type: 'error',
                                  message: 'Customer name must be 120 characters or fewer.',
                                }
                              : undefined
                        }
                      />

                      <TextInput
                        label="Phone Number"
                        placeholder="e.g. +84901234567"
                        inputMode="tel"
                        description={
                          newCustomerType === 'Individual'
                            ? '7–15 digits with an optional leading +. Must be unique for Individual customers.'
                            : '7–15 digits with an optional leading +, no spaces or hyphens.'
                        }
                        isRequired
                        isDisabled={creating}
                        value={newCustomerPhone}
                        onChange={(value) => {
                          setNewCustomerPhone(value);
                          setFieldErrors((prev) => ({ ...prev, newPhone: undefined }));
                        }}
                        status={
                          fieldErrors.newPhone
                            ? { type: 'error', message: fieldErrors.newPhone }
                            : undefined
                        }
                      />

                      <Selector
                        label="City Territory"
                        placeholder="Select a territory city..."
                        hasSearch
                        searchPlaceholder="Search city code or name..."
                        emptyText="No cities registered"
                        isRequired
                        isDisabled={creating}
                        options={cityOptions}
                        value={newCustomerCityCode}
                        onChange={(value) => {
                          setNewCustomerCityCode(value);
                          setFieldErrors((prev) => ({ ...prev, newCityCode: undefined }));
                        }}
                        status={
                          fieldErrors.newCityCode
                            ? { type: 'error', message: fieldErrors.newCityCode }
                            : undefined
                        }
                      />

                      <TextArea
                        label="Installation Address"
                        placeholder="Street address, building, district..."
                        isRequired
                        isDisabled={creating}
                        rows={2}
                        maxLength={240}
                        value={newCustomerAddress}
                        onChange={(value) => {
                          setNewCustomerAddress(value);
                          setFieldErrors((prev) => ({ ...prev, newAddress: undefined }));
                        }}
                        status={
                          fieldErrors.newAddress
                            ? { type: 'error', message: fieldErrors.newAddress }
                            : newCustomerAddress.trim().length > 240
                              ? {
                                  type: 'error',
                                  message: 'Installation address must be 240 characters or fewer.',
                                }
                              : undefined
                        }
                      />

                      <Selector
                        label="Customer Type"
                        isRequired
                        isDisabled={creating}
                        options={CUSTOMER_TYPE_OPTIONS}
                        value={newCustomerType}
                        onChange={(value) => {
                          setNewCustomerType(value);
                          setFieldErrors((prev) => ({ ...prev, newCustomerType: undefined }));
                        }}
                        status={
                          fieldErrors.newCustomerType
                            ? { type: 'error', message: fieldErrors.newCustomerType }
                            : undefined
                        }
                      />

                      <Text type="supporting">
                        A customer login (@username and one-time temporary password) is
                        automatically created with every new subscriber order.
                      </Text>
                    </>
                  )}

                  <Selector
                    label="Service Plan"
                    placeholder="Select service plan..."
                    hasSearch
                    searchPlaceholder="Search plan..."
                    emptyText="No active plans available"
                    isRequired
                    isDisabled={creating}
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
                    isDisabled={!isDialUpPlan || creating}
                    onChange={(checked) => setHasNexusLandline(checked)}
                  />

                  <Selector
                    label="Router / Equipment"
                    placeholder={
                      catalogLoading
                        ? 'Loading routers...'
                        : catalogError
                          ? 'Unable to load routers'
                          : hasInStockEquipment
                            ? 'Select a router / modem'
                            : 'No routers in stock'
                    }
                    isRequired
                    isDisabled={creating || catalogLoading || Boolean(catalogError) || equipmentOptions.length === 0}
                    description={
                      catalogError
                        ? 'Router inventory could not be loaded. Click Retry above to try again.'
                        : catalogLoading && equipmentOptions.length === 0
                          ? 'Loading active router inventory...'
                          : equipmentOptions.length === 0
                            ? 'No active routers available in inventory.'
                            : !hasInStockEquipment
                              ? 'All active routers are currently out of stock. Replenish inventory before creating new orders.'
                              : 'Required. Locked to this order through Technical survey and installation.'
                    }
                    options={equipmentOptions.map((eq) => ({
                      value: String(eq.id),
                      label: `${eq.name} (${formatUsd(eq.replacementPrice)})`,
                      description: eq.inStock ? 'In stock' : 'Out of stock',
                      disabled: !eq.inStock,
                    }))}
                    value={selectedEquipmentId}
                    onChange={(value) => {
                      setSelectedEquipmentId(value);
                      setFieldErrors((prev) => ({ ...prev, equipmentId: undefined }));
                    }}
                    status={
                      fieldErrors.equipmentId
                        ? { type: 'error', message: fieldErrors.equipmentId }
                        : catalogLoaded && !catalogError && !catalogLoading && equipmentOptions.length > 0 && !hasInStockEquipment
                          ? {
                              type: 'warning',
                              message: 'All routers are currently out of stock.',
                            }
                          : undefined
                    }
                  />

                  <TextInput
                    label="Connections / Equipment Qty"
                    placeholder="1"
                    inputMode="numeric"
                    isDisabled={creating}
                    value={connectionCount}
                    onChange={(value) => {
                      setConnectionCount(value);
                      setFieldErrors((prev) => ({ ...prev, connectionCount: undefined }));
                    }}
                    description="1 connection = 1 router, modem, or handset. Bulk deposit discount: 10–14 (25%), 15–24 (50%), 25–50 (75%), 51+ (100%)."
                    status={
                      fieldErrors.connectionCount
                        ? { type: 'error', message: fieldErrors.connectionCount }
                        : undefined
                    }
                  />
                </FormLayout>
              </form>

              {selectedCustomer ||
              selectedPlan ||
              (customerMode === 'new' && newCustomerName.trim()) ? (
                <Card variant="muted" padding={4}>
                  <MetadataList
                    columns={2}
                    title={<Heading level={4}>Order Snapshot Preview</Heading>}
                  >
                    <MetadataListItem label="Subscriber">
                      {customerMode === 'new'
                        ? newCustomerName.trim()
                          ? `${newCustomerName.trim()} (New ${newCustomerType || 'Individual'})`
                          : 'New walk-in subscriber'
                        : selectedCustomer
                          ? `${selectedCustomer.code} · ${selectedCustomer.name}`
                          : 'Not selected'}
                    </MetadataListItem>
                    <MetadataListItem label="Territory City">
                      {customerMode === 'new'
                        ? newCustomerCityCode
                          ? formatCityDisplay(newCustomerCityCode)
                          : '—'
                        : selectedCustomer
                          ? formatCityDisplay(selectedCustomer.cityCode)
                          : '—'}
                    </MetadataListItem>
                    <MetadataListItem label="Installation Address">
                      {customerMode === 'new'
                        ? newCustomerAddress.trim() || '—'
                        : selectedCustomer
                          ? selectedCustomer.address
                          : '—'}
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
                    <MetadataListItem label="Locked Router / Equipment">
                      {selectedEquipment ? (
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text weight="medium">
                            {`${selectedEquipment.name} (${formatUsd(selectedEquipment.replacementPrice)})`}
                          </Text>
                          <Token
                            size="sm"
                            color={selectedEquipment.inStock ? 'green' : 'red'}
                            label={selectedEquipment.inStock ? 'In stock' : 'Out of stock'}
                          />
                        </HStack>
                      ) : (
                        'Not selected'
                      )}
                    </MetadataListItem>
                    <MetadataListItem label="Connections / Equipment Qty">
                      <Text weight="medium">
                        {parsedCount > 1
                          ? `${parsedCount} connections / devices (Bulk Order)`
                          : '1 connection / device'}
                      </Text>
                    </MetadataListItem>
                    <MetadataListItem label="Landline Scope">
                      {selectedPlan?.type === 'D'
                        ? hasNexusLandline
                          ? 'Existing Nexus Landline'
                          : 'Requires Nexus Landline'
                        : 'Not Applicable'}
                    </MetadataListItem>
                  </MetadataList>
                </Card>
              ) : null}

              {liveEstimate && selectedPlan ? (
                <Card variant="muted" padding={4}>
                  <VStack gap={2}>
                    <HStack hAlign="between" vAlign="center">
                      <Text weight="semibold">Deposit &amp; Service Charge Estimate</Text>
                      <Token
                        size="sm"
                        color={liveEstimate.discountPercent > 0 ? 'green' : 'gray'}
                        label={
                          liveEstimate.discountPercent > 0
                            ? `${liveEstimate.discountPercent}% Deposit Discount`
                            : 'Standard Pricing'
                        }
                      />
                    </HStack>
                    <MetadataList columns={2}>
                      <MetadataListItem label="Gross Plan Rental">
                        {formatUsd(liveEstimate.rentalTotalUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Security Deposit">
                        {formatUsd(liveEstimate.securityDepositGrossUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Security Deposit Discount">
                        -{formatUsd(liveEstimate.bulkDiscountAmountUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Service Tax (12.24%)">
                        {formatUsd(liveEstimate.serviceTaxUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Deposit to collect separately">
                        {formatUsd(liveEstimate.netDepositUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Estimated service invoice">
                        {formatUsd(liveEstimate.serviceInvoiceTotalUsd)}
                      </MetadataListItem>
                      <MetadataListItem label="Optional advance quote (prepayment)">
                        {liveEstimate.advanceQuote.configured
                          ? formatUsd(liveEstimate.advanceQuote.quotedAmount)
                          : 'Policy not configured'}
                      </MetadataListItem>
                      <MetadataListItem label="Combined estimate across separate charges">
                        <Text weight="bold">{formatUsd(liveEstimate.totalEstimatedUsd)}</Text>
                      </MetadataListItem>
                    </MetadataList>
                    <Text type="supporting">
                      Advance changes payment timing. Only money actually received can settle a
                      service invoice; the quoted advance is not an extra charge in this total.
                    </Text>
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
                onClick={() => onOpenChange(false)}
              />
              <Button
                type="submit"
                form="create-retail-order-form"
                variant="primary"
                label="Create Order"
                isLoading={creating}
                isDisabled={
                  creating ||
                  catalogLoading ||
                  Boolean(catalogError) ||
                  (catalogLoaded &&
                    (plans.length === 0 ||
                      !hasInStockEquipment ||
                      (customerMode === 'existing' && activeCustomers.length === 0) ||
                      (customerMode === 'new' && cities.length === 0)))
                }
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Drawer>
  );
}

export interface TariffPlansDrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TariffPlansDrawer({
  isOpen,
  onOpenChange,
}: TariffPlansDrawerProps): JSX.Element {
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tariffTypeFilter, setTariffTypeFilter] = useState<TariffTypeFilter>('ALL');
  const [tariffSearch, setTariffSearch] = useState('');
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadPlans = useCallback(async () => {
    if (!isMountedRef.current) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await getPlans();
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setPlans(list.filter((p) => p.active));
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      setLoadError(extractErrorMessage(err, 'Could not load active service tariff plans.'));
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadPlans();
    });
    return () => {
      cancelled = true;
      requestSeqRef.current += 1;
    };
  }, [isOpen, loadPlans]);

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

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      side="end"
      width={720}
      label="Service Tariff Plans"
    >
      <Layout
        header={
          <DrawerHeader
            title="Active Service Tariff Plans"
            subtitle="Read-only reference for Dial-Up, Broadband, and Landline rates, cycles, and deposits."
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              <Card variant="muted" padding={3}>
                <VStack gap={1}>
                  <Text weight="semibold">Refundable Security Deposits &amp; Bulk Waivers</Text>
                  <Text type="supporting">
                    {`Broadband ${formatUsd(SECURITY_DEPOSIT_USD.B)} · Dial-Up ${formatUsd(SECURITY_DEPOSIT_USD.D)} · Landline ${formatUsd(SECURITY_DEPOSIT_USD.T)}.`}
                  </Text>
                  <Text type="supporting">
                    Security deposit discounts per order: 10–14 connections (25%), 15–24 connections
                    (50%), 25–50 connections (75%), 51+ connections (100%). Plan rental and usage
                    charges remain payable in full.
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

              {loadError ? (
                <Banner
                  status="error"
                  container="card"
                  collapsible={false}
                  title="Could not load tariff plans"
                  description={loadError}
                  endContent={
                    <Button
                      size="sm"
                      variant="secondary"
                      label="Retry"
                      isLoading={loading}
                      isDisabled={loading}
                      onClick={() => void loadPlans()}
                    />
                  }
                />
              ) : null}

              {loading && plans.length === 0 ? (
                <Center padding={6}>
                  <VStack gap={3} hAlign="center">
                    <Spinner size="md" label="Loading tariff plans..." />
                    <Text type="supporting">Loading active service tariff plans...</Text>
                  </VStack>
                </Center>
              ) : (
                <>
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
                </>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack hAlign="end">
              <Button
                variant="secondary"
                label="Close"
                onClick={() => onOpenChange(false)}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Drawer>
  );
}
