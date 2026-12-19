/**
 * Admin read-only Customer Directory and Document Archive workspace section.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import {
  PortalCredentialsBanner,
  type IssuedPortalCredentials,
} from '../../components/PortalCredentialsBanner';
import { ApiErrorBanner, CopyableId, CustomerStatusPill, ServerTruncationBanner } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import { RoutePath, useRouter } from '../../router/router';
import { getCollectionTotalCount } from '../../services/apiClient';
import { getCities } from '../../services/catalogApi';
import {
  getCustomers,
  provisionCustomerPortalLogin,
  resetCustomerPortalPassword,
  updateCustomer,
} from '../../services/operationsApi';
import type { CityView, CustomerStatus, CustomerView } from '../../types/nexus';
import { DocumentsSection } from '../shared/DocumentsSection';
import { extractErrorMessage, type AdminSectionProps, type CustomerRow } from './adminTypes';

export function CustomersSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
  initialView = 'directory',
}: AdminSectionProps & { initialView?: 'directory' | 'documents' }): JSX.Element {
  const toast = useToast();
  const { navigate } = useRouter();
  const viewMode = initialView;
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerView[]>([]);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [cities, setCities] = useState<CityView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerView | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [togglingCustomerId, setTogglingCustomerId] = useState<number | null>(null);
  const [provisioningCustomerId, setProvisioningCustomerId] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<CustomerView | null>(null);
  const [resettingCustomerId, setResettingCustomerId] = useState<number | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedPortalCredentials | null>(null);

  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const isMountedRef = useRef(true);
  const provisioningRef = useRef(false);
  const resettingRef = useRef(false);

  const trimmedInput = searchInput.trim();
  const isQueryTooLong = trimmedInput.length > 120;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getCities()
      .then((list) => {
        if (active && isMountedRef.current) setCities(list);
      })
      .catch(() => {
        // City names are an optional enrichment for the customer detail drawer.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isQueryTooLong) {
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmedInput);
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isQueryTooLong, trimmedInput]);

  const fetchCustomers = useCallback(
    async (query: string, silent = false) => {
      if (!isMountedRef.current) return;
      const seq = ++requestSeqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const data = await getCustomers(query || undefined);
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setCustomers(data);
        setServerTotal(getCollectionTotalCount(data));
        onCountChange(data.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load customer directory.'));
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
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled && isMountedRef.current) {
        return fetchCustomers(debouncedQuery, isSilent);
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, fetchCustomers, refreshTrigger]);

  const cityNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const city of cities) {
      map.set(city.code, city.name);
    }
    return map;
  }, [cities]);

  const formatCityDisplay = (cityCode: string): string => {
    const cityName = cityNameByCode.get(cityCode);
    return cityName ? `${cityCode} — ${cityName}` : `City ${cityCode}`;
  };

  const customerRows = useMemo<CustomerRow[]>(
    () => customers.map((customer) => ({ ...customer })),
    [customers],
  );
  const pagination = useClientPagination(customerRows, {
    resetKey: debouncedQuery,
  });

  const handleToggleCustomerStatus = async (customer: CustomerView, fromDrawer = false) => {
    if (togglingCustomerId !== null) return;
    const nextStatus: CustomerStatus = customer.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setTogglingCustomerId(customer.id);
    if (fromDrawer) {
      setDetailError(null);
    } else {
      setLoadError(null);
    }
    try {
      const updated = await updateCustomer(customer.id, {
        name: customer.name,
        phone: customer.phone,
        address: customer.address,
        cityCode: customer.cityCode,
        taxId: customer.taxId,
        email: customer.email,
        contactPerson: customer.contactPerson,
        customerType: customer.customerType,
        status: nextStatus,
      });
      if (!isMountedRef.current) return;
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSelectedCustomer((prev) => (prev && prev.id === updated.id ? updated : prev));
      toast({
        body:
          nextStatus === 'SUSPENDED'
            ? `Suspended customer account "${updated.name}" (${updated.code}).`
            : `Reactivated customer account "${updated.name}" (${updated.code}).`,
      });
    } catch (err) {
      if (!isMountedRef.current) return;
      const message = extractErrorMessage(
        err,
        `Could not update status for customer "${customer.name}".`,
      );
      if (fromDrawer) {
        setDetailError(message);
      } else {
        setLoadError(message);
      }
    } finally {
      if (isMountedRef.current) {
        setTogglingCustomerId(null);
      }
    }
  };

  const handleProvisionPortalLogin = async (customer: CustomerView, fromDrawer = false) => {
    if (
      provisioningRef.current ||
      provisioningCustomerId !== null ||
      customer.status !== 'ACTIVE' ||
      customer.portalUsername
    ) {
      return;
    }
    provisioningRef.current = true;
    setProvisioningCustomerId(customer.id);
    if (fromDrawer) {
      setDetailError(null);
    } else {
      setLoadError(null);
    }
    try {
      const provisioned = await provisionCustomerPortalLogin(customer.id);
      if (!isMountedRef.current) return;
      setIssuedCredentials({
        customerCode: provisioned.customerCode,
        customerName: customer.name,
        username: provisioned.username,
        temporaryPassword: provisioned.temporaryPassword,
        mode: 'created',
      });
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customer.id
            ? { ...c, portalUsername: provisioned.username, portalPasswordChangedByUser: false }
            : c,
        ),
      );
      setSelectedCustomer((prev) =>
        prev && prev.id === customer.id
          ? { ...prev, portalUsername: provisioned.username, portalPasswordChangedByUser: false }
          : prev,
      );
      toast({
        body: `Created login @${provisioned.username} for ${provisioned.customerCode}.`,
      });
      void fetchCustomers(debouncedQuery, true);
    } catch (err) {
      if (!isMountedRef.current) return;
      const message = extractErrorMessage(
        err,
        `Could not create login for customer "${customer.name}".`,
      );
      if (fromDrawer) {
        setDetailError(message);
      } else {
        setLoadError(message);
      }
    } finally {
      provisioningRef.current = false;
      if (isMountedRef.current) {
        setProvisioningCustomerId(null);
      }
    }
  };

  const openResetDialog = (customer: CustomerView) => {
    setDetailError(null);
    setResetError(null);
    setResetTarget(customer);
  };

  const handleConfirmResetPassword = async () => {
    if (!resetTarget || resettingRef.current || resettingCustomerId !== null) {
      return;
    }
    const target = resetTarget;
    resettingRef.current = true;
    setResettingCustomerId(target.id);
    setResetError(null);
    try {
      const reset = await resetCustomerPortalPassword(target.id);
      if (!isMountedRef.current) return;
      setIssuedCredentials({
        customerCode: reset.customerCode,
        customerName: target.name,
        username: reset.username,
        temporaryPassword: reset.temporaryPassword,
        mode: 'reset',
      });
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === target.id
            ? { ...c, portalUsername: reset.username, portalPasswordChangedByUser: false }
            : c,
        ),
      );
      setSelectedCustomer((prev) =>
        prev && prev.id === target.id
          ? { ...prev, portalUsername: reset.username, portalPasswordChangedByUser: false }
          : prev,
      );
      setResetTarget(null);
      toast({
        body: `Reset password for @${reset.username} (${reset.customerCode}).`,
      });
      void fetchCustomers(debouncedQuery, true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setResetError(
        extractErrorMessage(
          err,
          `Could not reset password for customer "${target.name}".`,
        ),
      );
    } finally {
      resettingRef.current = false;
      if (isMountedRef.current) {
        setResettingCustomerId(null);
      }
    }
  };

  const columns: TableColumn<CustomerRow>[] = [
    {
      key: 'code',
      header: 'Code',
      width: pixel(190),
      renderCell: (row) => <CopyableId value={row.code} label="Customer Code" />,
    },
    {
      key: 'name',
      header: 'Customer',
      width: proportional(2, { minWidth: 180 }),
      renderCell: (row) => (
        <VStack gap={0.5}>
          <Text weight="semibold">{row.name}</Text>
          {row.email ? <Text type="supporting">{row.email}</Text> : null}
        </VStack>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      width: pixel(135),
      renderCell: (row) => <Text type="body">{row.phone}</Text>,
    },
    {
      key: 'cityCode',
      header: 'City',
      width: pixel(145),
      renderCell: (row) => (
        <Token size="sm" color="gray" label={formatCityDisplay(row.cityCode)} />
      ),
    },
    {
      key: 'portalUsername',
      header: 'Login',
      width: pixel(170),
      renderCell: (row) =>
        row.portalUsername ? (
          <VStack gap={0.5}>
            <Token size="sm" color="blue" label={`@${row.portalUsername}`} />
            <Text type="supporting">
              {row.portalPasswordChangedByUser ? 'Custom password' : 'Temp password'}
            </Text>
          </VStack>
        ) : (
          <Text type="supporting">No login</Text>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      width: pixel(115),
      renderCell: (row) => <CustomerStatusPill status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(140),
      align: 'end',
      renderCell: (row) => {
        const isBusy =
          togglingCustomerId !== null ||
          provisioningCustomerId !== null ||
          resettingCustomerId !== null;
        const menuItems: DropdownMenuOption[] = [];

        if (row.status === 'ACTIVE' && !row.portalUsername) {
          menuItems.push({
            id: 'create-login',
            label: provisioningCustomerId === row.id ? 'Creating Login...' : 'Create Login',
            isDisabled: isBusy,
            onClick: () => void handleProvisionPortalLogin(row),
          });
        } else if (row.status === 'ACTIVE' && row.portalUsername) {
          menuItems.push({
            id: 'reset-password',
            label: resettingCustomerId === row.id ? 'Resetting Password...' : 'Reset Password',
            isDisabled: isBusy,
            onClick: () => openResetDialog(row),
          });
        }

        if (menuItems.length > 0) {
          menuItems.push({ type: 'divider' });
        }

        if (row.status === 'ACTIVE') {
          menuItems.push({
            id: 'suspend',
            label: togglingCustomerId === row.id ? 'Suspending...' : 'Suspend',
            variant: 'destructive',
            isDisabled: isBusy,
            onClick: () => void handleToggleCustomerStatus(row),
          });
        } else {
          menuItems.push({
            id: 'reactivate',
            label: togglingCustomerId === row.id ? 'Reactivating...' : 'Reactivate',
            isDisabled: isBusy,
            onClick: () => void handleToggleCustomerStatus(row),
          });
        }

        return (
          <HStack gap={1} hAlign="end" wrap="nowrap">
            <Button
              size="sm"
              variant="secondary"
              label="View"
              onClick={() => {
                setDetailError(null);
                setSelectedCustomer(row);
              }}
            />
            {menuItems.length > 0 ? (
              <MoreMenu
                size="sm"
                variant="ghost"
                alignment="end"
                label="More actions"
                items={menuItems}
              />
            ) : null}
          </HStack>
        );
      },
    },
  ];

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
        <SegmentedControl
          label="Customer workspace view"
          value={viewMode}
          onChange={(val) => {
            const next = val as 'directory' | 'documents';
            navigate(
              next === 'documents' ? RoutePath.ADMIN_DOCUMENTS : RoutePath.ADMIN_CUSTOMERS,
            );
          }}
        >
          <SegmentedControlItem value="directory" label="Customer Directory" />
          <SegmentedControlItem value="documents" label="Document Archive" />
        </SegmentedControl>
      </HStack>

      {viewMode === 'documents' ? (
        <DocumentsSection
          portalRole="Admin"
          refreshTrigger={refreshTrigger}
          onCountChange={onCountChange}
          onRefreshingChange={onRefreshingChange}
        />
      ) : (
        <Card padding={6}>
      <VStack gap={5}>
        <HStack hAlign="between" vAlign="end" wrap="wrap" gap={3}>
          <TextInput
            type="search"
            label="Search Customer Directory"
            placeholder="Search by CUS-000001, name, or phone..."
            startIcon={<Icon icon="search" />}
            hasClear
            width={360}
            value={searchInput}
            onChange={(value) => {
              setSearchInput(value);
              if (value === '') {
                setDebouncedQuery('');
              }
            }}
            onEnter={() => {
              if (!isQueryTooLong) {
                setDebouncedQuery(trimmedInput);
              }
            }}
            status={
              isQueryTooLong
                ? { type: 'error', message: 'Search text must be 120 characters or fewer.' }
                : undefined
            }
          />

          <HStack gap={2} vAlign="center">
            <Badge variant="neutral" label={`${customers.length} total`} />
            <Text type="supporting">Up to 100 newest matching subscribers</Text>
          </HStack>
        </HStack>

        <PortalCredentialsBanner
          credentials={issuedCredentials}
          onDismiss={() => setIssuedCredentials(null)}
        />

        <ApiErrorBanner
          title="Customer lookup error"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />
        <ServerTruncationBanner shown={customers.length} total={serverTotal} entityLabel="customers" />

        {loading && customers.length === 0 ? (
          <Center padding={8}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading customers..." />
              <Text type="supporting">Searching customer directory...</Text>
            </VStack>
          </Center>
        ) : (
          <>
            <Table<CustomerRow>
              aria-label="Customer Directory"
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
                  title="No matching customers"
                  description={
                    debouncedQuery
                      ? `No subscriber records matched "${debouncedQuery}".`
                      : 'No customers are currently registered.'
                  }
                  icon={<Icon icon="info" />}
                  actions={
                    debouncedQuery ? (
                      <Button
                        variant="secondary"
                        label="Clear Search"
                        onClick={() => {
                          setSearchInput('');
                          setDebouncedQuery('');
                        }}
                      />
                    ) : undefined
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
              label="Customer directory pagination"
            />
          </>
        )}
      </VStack>

      <Drawer
        isOpen={selectedCustomer !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedCustomer(null);
            setDetailError(null);
          }
        }}
        side="end"
        width={520}
        purpose="info"
        label={selectedCustomer ? `Customer ${selectedCustomer.code}` : 'Customer Details'}
      >
        <Layout
          header={
            <DrawerHeader
              title={selectedCustomer?.name ?? 'Customer Details'}
              subtitle={selectedCustomer?.code}
              endContent={
                selectedCustomer ? <CustomerStatusPill status={selectedCustomer.status} /> : undefined
              }
              onOpenChange={(open) => {
                if (!open) {
                  setSelectedCustomer(null);
                  setDetailError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              {selectedCustomer ? (
                <VStack gap={4}>
                  <ApiErrorBanner
                    title="Customer action failed"
                    error={detailError}
                    onDismiss={() => setDetailError(null)}
                  />
                  {issuedCredentials && issuedCredentials.customerCode === selectedCustomer.code ? (
                    <PortalCredentialsBanner
                      credentials={issuedCredentials}
                      onDismiss={() => setIssuedCredentials(null)}
                    />
                  ) : null}
                  <MetadataList
                    columns={2}
                    title={<Heading level={4}>Subscriber Telemetry</Heading>}
                  >
                    <MetadataListItem label="Customer Code">
                      <CopyableId value={selectedCustomer.code} label="Customer Code" />
                    </MetadataListItem>
                    <MetadataListItem label="Account Status">
                      <CustomerStatusPill status={selectedCustomer.status} />
                    </MetadataListItem>
                    <MetadataListItem label="Login">
                      {selectedCustomer.portalUsername ? (
                        <VStack gap={1}>
                          <CopyableId
                            value={selectedCustomer.portalUsername}
                            label="Username"
                          />
                          <Text type="supporting">
                            {selectedCustomer.portalPasswordChangedByUser
                              ? 'Customer has set a custom password'
                              : 'Using temporary counter password'}
                          </Text>
                        </VStack>
                      ) : (
                        <Text type="supporting">No login</Text>
                      )}
                    </MetadataListItem>
                    <MetadataListItem label="Internal Record ID">
                      #{selectedCustomer.id}
                    </MetadataListItem>
                    <MetadataListItem label="City Territory">
                      {formatCityDisplay(selectedCustomer.cityCode)}
                    </MetadataListItem>
                    <MetadataListItem label="Full Name">{selectedCustomer.name}</MetadataListItem>
                    <MetadataListItem label="Phone Number">{selectedCustomer.phone}</MetadataListItem>
                    <MetadataListItem label="Customer Type">
                      {selectedCustomer.customerType || 'Standard'}
                    </MetadataListItem>
                    <MetadataListItem label="Contact Person">
                      {selectedCustomer.contactPerson || '—'}
                    </MetadataListItem>
                    <MetadataListItem label="Email Address">
                      {selectedCustomer.email || '—'}
                    </MetadataListItem>
                    <MetadataListItem label="Tax ID">
                      {selectedCustomer.taxId || '—'}
                    </MetadataListItem>
                    <MetadataListItem label="Installation Address">
                      {selectedCustomer.address}
                    </MetadataListItem>
                  </MetadataList>
                </VStack>
              ) : (
                <EmptyState
                  title="No customer selected"
                  description="Choose a customer row to inspect subscriber details."
                  icon={<Icon icon="info" />}
                  isCompact
                />
              )}
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="between" gap={2} wrap="wrap">
                {selectedCustomer ? (
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant={selectedCustomer.status === 'ACTIVE' ? 'destructive' : 'primary'}
                      label={
                        selectedCustomer.status === 'ACTIVE'
                          ? 'Suspend Customer'
                          : 'Reactivate Customer'
                      }
                      isLoading={togglingCustomerId === selectedCustomer.id}
                      isDisabled={
                        togglingCustomerId !== null ||
                        provisioningCustomerId !== null ||
                        resettingCustomerId !== null
                      }
                      onClick={() => void handleToggleCustomerStatus(selectedCustomer, true)}
                    />
                    {selectedCustomer.status === 'ACTIVE' && !selectedCustomer.portalUsername ? (
                      <Button
                        variant="secondary"
                        label="Create Login"
                        isLoading={provisioningCustomerId === selectedCustomer.id}
                        isDisabled={
                          provisioningCustomerId !== null ||
                          togglingCustomerId !== null ||
                          resettingCustomerId !== null
                        }
                        onClick={() => void handleProvisionPortalLogin(selectedCustomer, true)}
                      />
                    ) : selectedCustomer.status === 'ACTIVE' && selectedCustomer.portalUsername ? (
                      <Button
                        variant="secondary"
                        label="Reset Password"
                        isLoading={resettingCustomerId === selectedCustomer.id}
                        isDisabled={
                          provisioningCustomerId !== null ||
                          togglingCustomerId !== null ||
                          resettingCustomerId !== null
                        }
                        onClick={() => openResetDialog(selectedCustomer)}
                      />
                    ) : null}
                  </HStack>
                ) : null}
                <Button
                  variant="secondary"
                  label="Close"
                  onClick={() => {
                    setSelectedCustomer(null);
                    setDetailError(null);
                  }}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      <Dialog
        isOpen={resetTarget !== null}
        onOpenChange={(open) => {
          if (!open && resettingCustomerId === null) {
            setResetTarget(null);
            setResetError(null);
          }
        }}
        purpose="form"
        width={480}
      >
        <Layout
          header={
            <DialogHeader
              title="Reset Customer Password"
              subtitle={
                resetTarget
                  ? `${resetTarget.name} (${resetTarget.code}) — @${resetTarget.portalUsername}`
                  : undefined
              }
              onOpenChange={(open) => {
                if (!open && resettingCustomerId === null) {
                  setResetTarget(null);
                  setResetError(null);
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Could not reset password"
                  error={resetError}
                  onDismiss={() => setResetError(null)}
                />
                <Text type="body">
                  {resetTarget?.portalPasswordChangedByUser
                    ? 'This subscriber has already set their own custom password. Proceeding as Admin will immediately invalidate their current password, disconnect live notification streams, clear registered push tokens, and generate a new one-time temporary password.'
                    : 'This generates a new one-time temporary password for this subscriber, immediately invalidates the previous temporary password, disconnects live notification streams, and clears registered push tokens.'}
                </Text>
                <Text type="supporting">
                  The new temporary password is displayed once so you can share it securely with the subscriber.
                </Text>
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <HStack hAlign="end" gap={2}>
                <Button
                  variant="ghost"
                  label="Cancel"
                  isDisabled={resettingCustomerId !== null}
                  onClick={() => {
                    setResetTarget(null);
                    setResetError(null);
                  }}
                />
                <Button
                  variant={resetTarget?.portalPasswordChangedByUser ? 'destructive' : 'primary'}
                  label="Reset Password"
                  isLoading={resettingCustomerId !== null}
                  isDisabled={resettingCustomerId !== null}
                  onClick={() => void handleConfirmResetPassword()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
        </Card>
      )}
    </VStack>
  );
}
