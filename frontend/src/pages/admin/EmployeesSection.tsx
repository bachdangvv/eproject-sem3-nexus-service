/**
 * Admin staff accounts roster and provisioning section (GET/POST/PUT/DELETE /api/employees).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token, type TokenColor } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, StatusLabel } from '../../components/StatusViews';
import { TablePaginationFooter } from '../../components/TablePagination';
import { useClientPagination } from '../../hooks/useClientPagination';
import {
  createEmployee,
  deactivateEmployee,
  getEmployees,
  updateEmployee,
} from '../../services/staffApi';
import type { EmployeeView, StaffRole, UserRole } from '../../types/nexus';
import {
  extractErrorMessage,
  extractFieldErrors,
  STAFF_ROLE_OPTIONS,
  USERNAME_REGEX,
  type AdminSectionProps,
  type EmployeeRow,
} from './adminTypes';

const ROLE_TOKEN_COLOR: Record<UserRole, TokenColor> = {
  Admin: 'purple',
  Retail: 'blue',
  Technical: 'teal',
  TechLead: 'purple',
  Billing: 'green',
  Customer: 'orange',
};

const ROLE_FILTER_OPTIONS = [{ value: 'ALL', label: 'All Roles' }, ...STAFF_ROLE_OPTIONS];

function RoleToken({ role }: { role: UserRole }): JSX.Element {
  return <Token size="sm" color={ROLE_TOKEN_COLOR[role] ?? 'default'} label={role} />;
}

export function EmployeesSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: AdminSectionProps): JSX.Element {
  const toast = useToast();
  const [employees, setEmployees] = useState<EmployeeView[]>([]);
  const [registeredUsernames, setRegisteredUsernames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<StaffRole>('Retail');
  const [password, setPassword] = useState('');

  const [usernameTouched, setUsernameTouched] = useState(false);
  const [displayNameTouched, setDisplayNameTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);

  const [serverFieldErrors, setServerFieldErrors] = useState<{
    username?: string;
    displayName?: string;
    role?: string;
    password?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingEmployee, setEditingEmployee] = useState<EmployeeView | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('Retail');
  const [editPassword, setEditPassword] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingEmployeeId, setTogglingEmployeeId] = useState<number | null>(null);

  const hasLoadedOnceRef = useRef(false);
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadEmployees = useCallback(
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
        const data = await getEmployees();
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        const staffOnly = data.filter((emp) => emp.role !== 'Customer');
        setRegisteredUsernames(data.map((emp) => emp.username.toLowerCase()));
        setEmployees(staffOnly);
        onCountChange(staffOnly.length);
      } catch (err) {
        if (!isMountedRef.current || seq !== requestSeqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load staff roster.'));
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
    void loadEmployees(isSilent);
  }, [loadEmployees, refreshTrigger]);

  const trimmedUsername = username.trim();
  const trimmedDisplayName = displayName.trim();

  const isUsernameFormatValid = USERNAME_REGEX.test(trimmedUsername);
  const isDuplicateUsername = useMemo(
    () =>
      isUsernameFormatValid && registeredUsernames.includes(trimmedUsername.toLowerCase()),
    [registeredUsernames, isUsernameFormatValid, trimmedUsername],
  );
  const isDisplayNameValid = trimmedDisplayName.length >= 1 && trimmedDisplayName.length <= 100;
  const isPasswordValid =
    password.trim().length > 0 && password.length >= 12 && password.length <= 128;

  const isFormValid =
    isUsernameFormatValid && !isDuplicateUsername && isDisplayNameValid && isPasswordValid;

  const usernameStatus = useMemo(() => {
    if (serverFieldErrors.username) {
      return { type: 'error' as const, message: serverFieldErrors.username };
    }
    if (!trimmedUsername && !usernameTouched) {
      return undefined;
    }
    if (!isUsernameFormatValid) {
      return {
        type: 'error' as const,
        message: 'Username must be 3–40 characters using letters, numbers, ".", "_", or "-".',
      };
    }
    if (isDuplicateUsername) {
      return {
        type: 'error' as const,
        message: `Username "${trimmedUsername.toLowerCase()}" is already registered.`,
      };
    }
    return {
      type: 'success' as const,
      message: `Available (will be stored as "${trimmedUsername.toLowerCase()}").`,
    };
  }, [
    isDuplicateUsername,
    isUsernameFormatValid,
    serverFieldErrors.username,
    trimmedUsername,
    usernameTouched,
  ]);

  const displayNameStatus = useMemo(() => {
    if (serverFieldErrors.displayName) {
      return { type: 'error' as const, message: serverFieldErrors.displayName };
    }
    if (!trimmedDisplayName && !displayNameTouched) {
      return undefined;
    }
    if (!trimmedDisplayName) {
      return { type: 'error' as const, message: 'Display name is required.' };
    }
    if (trimmedDisplayName.length > 100) {
      return { type: 'error' as const, message: 'Display name must be 100 characters or fewer.' };
    }
    return undefined;
  }, [displayNameTouched, serverFieldErrors.displayName, trimmedDisplayName]);

  const passwordStatus = useMemo(() => {
    if (serverFieldErrors.password) {
      return { type: 'error' as const, message: serverFieldErrors.password };
    }
    if (!password && !passwordTouched) {
      return undefined;
    }
    if (!password) {
      return { type: 'error' as const, message: 'Password is required (minimum 12 characters).' };
    }
    if (password.trim().length === 0) {
      return { type: 'error' as const, message: 'Password cannot consist solely of whitespace.' };
    }
    if (password.length < 12) {
      return {
        type: 'error' as const,
        message: `Password must be at least 12 characters (${password.length}/12).`,
      };
    }
    if (password.length > 128) {
      return {
        type: 'error' as const,
        message: 'Password must be 128 characters or fewer.',
      };
    }
    return {
      type: 'success' as const,
      message: `Password length valid (${password.length} characters).`,
    };
  }, [password, passwordTouched, serverFieldErrors.password]);

  const filteredEmployees = useMemo<EmployeeRow[]>(() => {
    const needle = searchQuery.trim().toLowerCase();
    return employees
      .filter((emp) => {
        if (roleFilter !== 'ALL' && emp.role !== roleFilter) {
          return false;
        }
        if (!needle) return true;
        return (
          emp.username.toLowerCase().includes(needle) ||
          emp.displayName.toLowerCase().includes(needle) ||
          emp.role.toLowerCase().includes(needle)
        );
      })
      .map((emp) => ({ ...emp }));
  }, [employees, roleFilter, searchQuery]);

  const pagination = useClientPagination(filteredEmployees, {
    resetKey: `${roleFilter}:${searchQuery.trim().toLowerCase()}`,
  });

  const openCreateDrawer = () => {
    setUsername('');
    setDisplayName('');
    setRole('Retail');
    setPassword('');
    setUsernameTouched(false);
    setDisplayNameTouched(false);
    setPasswordTouched(false);
    setServerFieldErrors({});
    setSubmitError(null);
    setIsCreateOpen(true);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setUsernameTouched(true);
    setDisplayNameTouched(true);
    setPasswordTouched(true);
    setSubmitError(null);
    setServerFieldErrors({});

    if (!isFormValid) {
      return;
    }

    setSubmitting(true);
    try {
      const created = await createEmployee({
        username: trimmedUsername,
        displayName: trimmedDisplayName,
        role,
        password,
      });
      if (!isMountedRef.current) return;
      setIsCreateOpen(false);
      toast({ body: `Registered staff account "${created.username}" (${created.role}).` });
      pagination.focusItem((item) => item.id === created.id);
      await loadEmployees(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      const fields = extractFieldErrors(err);
      setServerFieldErrors({
        username: fields.username,
        displayName: fields.displayname,
        role: fields.role,
        password: fields.password,
      });
      setSubmitError(extractErrorMessage(err, 'Could not register staff account.'));
    } finally {
      if (isMountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const handleEditEmployeeSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingEmployee || savingEdit) return;
    const nextDisplayName = editDisplayName.trim();
    if (!nextDisplayName || nextDisplayName.length > 100) {
      setEditError('Display name is required (1–100 characters).');
      return;
    }
    if (editPassword.length > 0 && (editPassword.length < 12 || editPassword.length > 128)) {
      setEditError('New password must be 12–128 characters, or left empty to keep current.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    const isCustomerAccount = editingEmployee.role === 'Customer';
    try {
      const updated = await updateEmployee(editingEmployee.id, {
        displayName: nextDisplayName,
        role: isCustomerAccount ? 'Customer' : editRole,
        password: editPassword.length > 0 ? editPassword : null,
        retailShopId: isCustomerAccount ? null : undefined,
      });
      if (!isMountedRef.current) return;
      setEditingEmployee(null);
      toast({ body: `Updated account "${updated.username}" (${updated.role}).` });
      pagination.focusItem((item) => item.id === updated.id);
      await loadEmployees(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setEditError(extractErrorMessage(err, 'Could not update staff account.'));
    } finally {
      if (isMountedRef.current) {
        setSavingEdit(false);
      }
    }
  };

  const handleToggleEmployeeActive = async (emp: EmployeeRow) => {
    if (togglingEmployeeId !== null) return;
    setTogglingEmployeeId(emp.id);
    setLoadError(null);
    const isCurrentlyActive = emp.active !== false;
    try {
      const updated = isCurrentlyActive
        ? await deactivateEmployee(emp.id)
        : await updateEmployee(emp.id, {
            displayName: emp.displayName,
            role: emp.role,
            active: true,
            retailShopId: emp.retailShopId ?? null,
          });
      if (!isMountedRef.current) return;
      toast({
        body: isCurrentlyActive
          ? `Deactivated account "${updated.username}".`
          : `Reactivated account "${updated.username}".`,
      });
      await loadEmployees(true);
    } catch (err) {
      if (!isMountedRef.current) return;
      setLoadError(
        extractErrorMessage(
          err,
          isCurrentlyActive
            ? `Could not deactivate account "${emp.username}".`
            : `Could not reactivate account "${emp.username}".`,
        ),
      );
    } finally {
      if (isMountedRef.current) {
        setTogglingEmployeeId(null);
      }
    }
  };

  const columns: TableColumn<EmployeeRow>[] = [
    {
      key: 'username',
      header: 'Username',
      width: proportional(1, { minWidth: 140 }),
      renderCell: (row) => <Code>{row.username}</Code>,
    },
    {
      key: 'displayName',
      header: 'Display Name',
      width: proportional(1.4, { minWidth: 160 }),
      renderCell: (row) => <Text weight="semibold">{row.displayName}</Text>,
    },
    {
      key: 'role',
      header: 'Role',
      width: pixel(120),
      renderCell: (row) => <RoleToken role={row.role} />,
    },
    {
      key: 'active',
      header: 'Status',
      width: pixel(115),
      renderCell: (row) => (
        <StatusLabel
          variant={row.active !== false ? 'success' : 'neutral'}
          label={row.active !== false ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      width: pixel(145),
      align: 'end',
      renderCell: (row) => {
        const isActive = row.active !== false;
        const menuItems: DropdownMenuOption[] = [
          {
            id: isActive ? 'deactivate' : 'reactivate',
            label:
              togglingEmployeeId === row.id
                ? isActive
                  ? 'Deactivating...'
                  : 'Reactivating...'
                : isActive
                  ? 'Deactivate'
                  : 'Reactivate',
            variant: isActive ? 'destructive' : 'default',
            isDisabled: togglingEmployeeId !== null,
            onClick: () => void handleToggleEmployeeActive(row),
          },
        ];

        return (
          <HStack gap={1} hAlign="end" wrap="nowrap">
            <Button
              size="sm"
              variant="secondary"
              label="Edit"
              onClick={() => {
                setEditingEmployee(row);
                setEditDisplayName(row.displayName);
                setEditRole(row.role);
                setEditPassword('');
                setEditError(null);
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
    <Card padding={6}>
      <VStack gap={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Selector
              label="Filter by Role"
              isLabelHidden
              options={ROLE_FILTER_OPTIONS}
              value={roleFilter}
              onChange={setRoleFilter}
            />
            <TextInput
              type="search"
              label="Filter Staff"
              isLabelHidden
              placeholder="Search username or name..."
              startIcon={<Icon icon="search" />}
              hasClear
              width={260}
              value={searchQuery}
              onChange={setSearchQuery}
            />
          </HStack>
          <Button variant="primary" label="Register Staff" onClick={openCreateDrawer} />
        </HStack>

        <ApiErrorBanner
          title="Failed to load staff roster"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />

        {loading && employees.length === 0 ? (
          <Center padding={8}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading staff accounts..." />
              <Text type="supporting">Loading staff accounts...</Text>
            </VStack>
          </Center>
        ) : (
          <>
            <Table<EmployeeRow>
              aria-label="Staff Roster"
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
                  title="No accounts found"
                  description={
                    searchQuery.trim() || roleFilter !== 'ALL'
                      ? 'No accounts match your current search or role filter.'
                      : 'Register a department staff account to grant workspace access.'
                  }
                  icon={<Icon icon="info" />}
                  actions={
                    searchQuery.trim() || roleFilter !== 'ALL' ? (
                      <Button
                        variant="secondary"
                        label="Reset Filters"
                        onClick={() => {
                          setSearchQuery('');
                          setRoleFilter('ALL');
                        }}
                      />
                    ) : (
                      <Button variant="primary" label="Register Staff" onClick={openCreateDrawer} />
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
              label="Staff roster pagination"
            />
          </>
        )}
      </VStack>

      <Drawer
        isOpen={isCreateOpen}
        onOpenChange={(open) => {
          if (!open && !submitting) setIsCreateOpen(false);
        }}
        purpose="form"
        side="end"
        width={480}
        label="Register Staff Account"
      >
        <Layout
          header={
            <DrawerHeader
              title="Register Staff Account"
              subtitle="Provision a new department login. Usernames are normalized to lowercase."
              onOpenChange={(open) => {
                if (!open && !submitting) setIsCreateOpen(false);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Could not register employee"
                  error={submitError}
                  onDismiss={() => setSubmitError(null)}
                />
                <form id="create-employee-form" onSubmit={(e) => void handleSubmit(e)}>
                  <FormLayout>
                    <TextInput
                      label="Username"
                      placeholder="e.g. retail.alice"
                      autoComplete="off"
                      description="3–40 characters: letters, numbers, '.', '_', or '-'."
                      isRequired
                      value={username}
                      onChange={(value) => {
                        setUsername(value);
                        setUsernameTouched(true);
                        setServerFieldErrors((prev) => ({ ...prev, username: undefined }));
                        setSubmitError(null);
                      }}
                      status={usernameStatus}
                    />
                    <TextInput
                      label="Display Name"
                      placeholder="e.g. Alice Nguyen"
                      isRequired
                      value={displayName}
                      onChange={(value) => {
                        setDisplayName(value);
                        setDisplayNameTouched(true);
                        setServerFieldErrors((prev) => ({ ...prev, displayName: undefined }));
                        setSubmitError(null);
                      }}
                      status={displayNameStatus}
                    />
                    <Selector
                      label="Department Role"
                      isRequired
                      options={STAFF_ROLE_OPTIONS}
                      value={role}
                      onChange={(value) => {
                        setRole(value as StaffRole);
                        setServerFieldErrors((prev) => ({ ...prev, role: undefined }));
                      }}
                      status={
                        serverFieldErrors.role
                          ? { type: 'error', message: serverFieldErrors.role }
                          : undefined
                      }
                    />
                    <TextInput
                      type="password"
                      label="Password"
                      placeholder="Minimum 12 characters"
                      autoComplete="new-password"
                      description="Must be between 12 and 128 characters."
                      isRequired
                      value={password}
                      onChange={(value) => {
                        setPassword(value);
                        setPasswordTouched(true);
                        setServerFieldErrors((prev) => ({ ...prev, password: undefined }));
                        setSubmitError(null);
                      }}
                      status={passwordStatus}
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
                  isDisabled={submitting}
                  onClick={() => setIsCreateOpen(false)}
                />
                <Button
                  type="submit"
                  form="create-employee-form"
                  variant="primary"
                  label="Register Staff"
                  isLoading={submitting}
                  isDisabled={!isFormValid || submitting}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>

      <Drawer
        isOpen={editingEmployee !== null}
        onOpenChange={(open) => {
          if (!open && !savingEdit) setEditingEmployee(null);
        }}
        purpose="form"
        side="end"
        width={480}
        label="Edit Account"
      >
        <Layout
          header={
            <DrawerHeader
              title={editingEmployee ? `Edit Account: ${editingEmployee.username}` : 'Edit Account'}
              subtitle={
                editingEmployee?.role === 'Customer'
                  ? 'Update display name or reset password for this customer login.'
                  : 'Update display name, department role, or reset password.'
              }
              onOpenChange={(open) => {
                if (!open && !savingEdit) setEditingEmployee(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={4}>
                <ApiErrorBanner
                  title="Could not update employee"
                  error={editError}
                  onDismiss={() => setEditError(null)}
                />
                <form id="edit-employee-form" onSubmit={(e) => void handleEditEmployeeSubmit(e)}>
                  <FormLayout>
                    <TextInput
                      label="Display Name"
                      isRequired
                      value={editDisplayName}
                      onChange={setEditDisplayName}
                    />
                    {editingEmployee?.role === 'Customer' ? (
                      <VStack gap={1}>
                        <Text type="supporting" weight="medium">
                          Account Role
                        </Text>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <RoleToken role="Customer" />
                          <Text type="supporting">
                            Customer role is immutable and cannot be assigned a retail shop.
                          </Text>
                        </HStack>
                      </VStack>
                    ) : (
                      <Selector
                        label="Department Role"
                        isRequired
                        options={STAFF_ROLE_OPTIONS}
                        value={editRole}
                        onChange={(value) => setEditRole(value as UserRole)}
                      />
                    )}
                    <TextInput
                      type="password"
                      label="Reset Password"
                      placeholder="Leave empty to keep current password"
                      description="If provided, must be 12–128 characters."
                      isOptional
                      autoComplete="new-password"
                      value={editPassword}
                      onChange={setEditPassword}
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
                  isDisabled={savingEdit}
                  onClick={() => setEditingEmployee(null)}
                />
                <Button
                  type="submit"
                  form="edit-employee-form"
                  variant="primary"
                  label="Save Changes"
                  isLoading={savingEdit}
                  isDisabled={savingEdit || !editDisplayName.trim()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Drawer>
    </Card>
  );
}
