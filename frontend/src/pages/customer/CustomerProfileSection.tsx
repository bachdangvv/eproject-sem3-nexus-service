/**
 * Customer subscriber profile view and contact information editor (/customer/profile).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import {
  ApiErrorBanner,
  CopyableId,
  CustomerStatusPill,
  StatusLabel,
} from '../../components/StatusViews';
import { useAuth } from '../../context/AuthContext';
import { changeCustomerPassword, getProfile, updateProfile } from '../../services/customerApi';
import { getPublicCities } from '../../services/publicApi';
import type { CityView, CustomerProfileView } from '../../types/nexus';
import {
  validateCustomerPasswordChange,
  type PasswordChangeFieldErrors,
} from '../../utils/passwordValidation';
import {
  extractErrorMessage,
  extractFieldErrors,
  type CustomerSectionProps,
} from './customerTypes';

const PHONE_REGEX = /^\+?[0-9]{7,15}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ProfileFieldErrors {
  name?: string;
  phone?: string;
  email?: string;
  cityCode?: string;
  address?: string;
  contactPerson?: string;
  taxId?: string;
}

export function CustomerProfileSection({
  refreshTrigger,
  onCountChange,
  onRefreshingChange,
}: CustomerSectionProps): JSX.Element {
  const { refreshSession } = useAuth();
  const toast = useToast();

  const [profile, setProfile] = useState<CustomerProfileView | null>(null);
  const [cities, setCities] = useState<CityView[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [cityCode, setCityCode] = useState('');
  const [address, setAddress] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [taxId, setTaxId] = useState('');

  const [fieldErrors, setFieldErrors] = useState<ProfileFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editTab, setEditTab] = useState<'details' | 'password'>('details');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<PasswordChangeFieldErrors>({});
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const isMountedRef = useRef(true);
  const hasLoadedRef = useRef(false);
  const seqRef = useRef(0);
  const changingPasswordRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const populateForm = useCallback((p: CustomerProfileView) => {
    setName(p.name);
    setPhone(p.phone);
    setEmail(p.email ?? '');
    setCityCode(p.cityCode);
    setAddress(p.address);
    setContactPerson(p.contactPerson ?? '');
    setTaxId(p.taxId ?? '');
    setFieldErrors({});
  }, []);

  const loadData = useCallback(
    async (silent = false) => {
      const seq = ++seqRef.current;
      if (silent) {
        onRefreshingChange(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const [profileData, cityList] = await Promise.all([getProfile(), getPublicCities()]);
        if (!isMountedRef.current || seq !== seqRef.current) return;
        setProfile(profileData);
        setCities(cityList);
        populateForm(profileData);
        onCountChange(null);
      } catch (err) {
        if (!isMountedRef.current || seq !== seqRef.current) return;
        setLoadError(extractErrorMessage(err, 'Failed to load subscriber profile.'));
      } finally {
        if (isMountedRef.current && seq === seqRef.current) {
          setLoading(false);
          onRefreshingChange(false);
        }
      }
    },
    [onCountChange, onRefreshingChange, populateForm],
  );

  useEffect(() => {
    const silent = hasLoadedRef.current && refreshTrigger > 0;
    hasLoadedRef.current = true;
    void loadData(silent);
  }, [loadData, refreshTrigger]);

  const cityOptions = useMemo(
    () =>
      cities.map((c) => ({
        value: c.code,
        label: `${c.code} — ${c.name}`,
      })),
    [cities],
  );

  const isSuspended = profile?.status === 'SUSPENDED';

  const validate = (): ProfileFieldErrors => {
    const errors: ProfileFieldErrors = {};
    if (!name.trim()) {
      errors.name = 'Full name or organization name is required.';
    } else if (name.trim().length > 120) {
      errors.name = 'Name must be 120 characters or fewer.';
    }
    if (!phone.trim()) {
      errors.phone = 'Phone number is required.';
    } else if (!PHONE_REGEX.test(phone.trim())) {
      errors.phone = 'Phone must be 7-15 digits (optional leading +).';
    }
    if (email.trim() && (!EMAIL_REGEX.test(email.trim()) || email.trim().length > 160)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!cityCode.trim()) {
      errors.cityCode = 'Select a territory city.';
    }
    if (!address.trim()) {
      errors.address = 'Installation address is required.';
    } else if (address.trim().length > 240) {
      errors.address = 'Address must be 240 characters or fewer.';
    }
    if (contactPerson.trim().length > 120) {
      errors.contactPerson = 'Contact person must be 120 characters or fewer.';
    }
    if (taxId.trim().length > 32) {
      errors.taxId = 'Tax ID must be 32 characters or fewer.';
    }
    return errors;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile || saving) return;
    setSaveError(null);

    const validationErrors = validate();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        cityCode: cityCode.trim(),
        email: email.trim() || null,
        contactPerson: contactPerson.trim() || null,
        taxId: taxId.trim() || null,
        customerType: profile.customerType ?? null,
      });
      if (!isMountedRef.current) return;
      setProfile(updated);
      populateForm(updated);
      await refreshSession().catch(() => {});
      if (!isMountedRef.current) return;
      setIsEditOpen(false);
      toast({ body: 'Subscriber profile updated.' });
    } catch (err) {
      if (!isMountedRef.current) return;
      const serverFields = extractFieldErrors(err);
      const errorMessage = extractErrorMessage(err, 'Could not update profile.');
      const duplicatePhoneHint = errorMessage.toLowerCase().includes('phone number')
        ? errorMessage
        : undefined;
      setFieldErrors((prev) => ({
        ...prev,
        name: serverFields.name ?? prev.name,
        phone: serverFields.phone ?? duplicatePhoneHint ?? prev.phone,
        email: serverFields.email ?? prev.email,
        cityCode: serverFields.citycode ?? prev.cityCode,
        address: serverFields.address ?? prev.address,
        contactPerson: serverFields.contactperson ?? prev.contactPerson,
        taxId: serverFields.taxid ?? prev.taxId,
      }));
      setSaveError(errorMessage);
    } finally {
      if (isMountedRef.current) {
        setSaving(false);
      }
    }
  };

  const openEditDrawer = (initialTab: 'details' | 'password' = 'details') => {
    if (!profile) return;
    populateForm(profile);
    setSaveError(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordFieldErrors({});
    setPasswordError(null);
    setEditTab(initialTab);
    setIsEditOpen(true);
  };

  const handleChangePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile || isSuspended || changingPasswordRef.current || changingPassword) return;
    setPasswordError(null);

    const validationErrors = validateCustomerPasswordChange(
      currentPassword,
      newPassword,
      confirmNewPassword,
    );
    setPasswordFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    changingPasswordRef.current = true;
    setChangingPassword(true);
    try {
      await changeCustomerPassword({
        currentPassword,
        newPassword,
      });
      if (!isMountedRef.current) return;
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordFieldErrors({});
      setPasswordError(null);
      setIsEditOpen(false);
      toast({ body: 'Password updated successfully.' });
    } catch (err) {
      if (!isMountedRef.current) return;
      const serverFields = extractFieldErrors(err);
      setPasswordFieldErrors((prev) => ({
        ...prev,
        currentPassword: serverFields.currentpassword ?? prev.currentPassword,
        newPassword: serverFields.newpassword ?? prev.newPassword,
      }));
      setPasswordError(extractErrorMessage(err, 'Could not update password.'));
    } finally {
      changingPasswordRef.current = false;
      if (isMountedRef.current) {
        setChangingPassword(false);
      }
    }
  };

  const cityLabel = useMemo(() => {
    if (!profile) return '—';
    const match = cities.find((c) => c.code === profile.cityCode);
    return match ? `${match.code} — ${match.name}` : `City ${profile.cityCode}`;
  }, [cities, profile]);

  if (loading && !profile) {
    return (
      <Center axis="horizontal" width="100%">
        <Card padding={6} width="100%" maxWidth={720}>
          <Center padding={6}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading subscriber profile..." />
              <Text type="supporting">Loading account profile and territory data...</Text>
            </VStack>
          </Center>
        </Card>
      </Center>
    );
  }

  const showCorporateFields = Boolean(
    profile &&
      (profile.contactPerson ||
        profile.taxId ||
        (profile.customerType && profile.customerType !== 'Individual')),
  );
  const isDrawerBusy = saving || changingPassword;

  return (
    <Center axis="horizontal" width="100%">
      <VStack gap={4} width="100%" maxWidth={720}>
        <ApiErrorBanner
          title="Failed to load profile"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />

        {isSuspended && (
          <Banner
            status="warning"
            container="card"
            collapsible={false}
            title="Account Suspended"
            description="Your subscriber account is suspended. You can inspect your records in read-only mode, but profile edits, online payments, plan changes, queries, and feedback are blocked until an administrator reactivates your account."
          />
        )}

        {profile && (
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="start" wrap="wrap" gap={3}>
                <VStack gap={1.5}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Heading level={1}>{profile.name}</Heading>
                    <CustomerStatusPill status={profile.status} />
                  </HStack>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <CopyableId value={profile.code} label="Customer Code" />
                    <Code>{profile.username}</Code>
                    <StatusLabel
                      variant={profile.active ? 'success' : 'error'}
                      label={profile.active ? 'Login Active' : 'Login Deactivated'}
                    />
                  </HStack>
                </VStack>

                <Button
                  size="sm"
                  variant="primary"
                  label="Edit Profile"
                  isDisabled={isSuspended || !profile}
                  onClick={() => openEditDrawer('details')}
                />
              </HStack>

              <Divider />

              <MetadataList columns={2}>
                <MetadataListItem label="Phone">{profile.phone}</MetadataListItem>
                <MetadataListItem label="Email">{profile.email || '—'}</MetadataListItem>
                <MetadataListItem label="Territory City">{cityLabel}</MetadataListItem>
                <MetadataListItem label="Customer Type">{profile.customerType || '—'}</MetadataListItem>
                <MetadataListItem label="Installation Address">{profile.address}</MetadataListItem>
                {showCorporateFields && (
                  <>
                    <MetadataListItem label="Contact Person">
                      {profile.contactPerson || '—'}
                    </MetadataListItem>
                    <MetadataListItem label="Tax ID">{profile.taxId || '—'}</MetadataListItem>
                  </>
                )}
              </MetadataList>
            </VStack>
          </Card>
        )}

        <Drawer
          isOpen={isEditOpen}
          onOpenChange={(open) => {
            if (!isDrawerBusy) setIsEditOpen(open);
          }}
          side="end"
          width={540}
          purpose="form"
          label="Edit Profile"
        >
          <Layout
            header={
              <DrawerHeader
                title="Edit Profile"
                subtitle={
                  editTab === 'details'
                    ? 'Update your installation address, phone, and contact preferences.'
                    : 'Choose a strong password between 12 and 128 characters.'
                }
                onOpenChange={(open) => {
                  if (!isDrawerBusy) setIsEditOpen(open);
                }}
              />
            }
            content={
              <LayoutContent>
                <VStack gap={4}>
                  <SegmentedControl
                    label="Edit profile section"
                    value={editTab}
                    onChange={(val) => {
                      if (isDrawerBusy) return;
                      setEditTab(val as 'details' | 'password');
                    }}
                  >
                    <SegmentedControlItem value="details" label="Profile Details" />
                    <SegmentedControlItem value="password" label="Change Password" />
                  </SegmentedControl>

                  {editTab === 'details' ? (
                    <>
                      <ApiErrorBanner
                        title="Could not save profile"
                        error={saveError}
                        onDismiss={() => setSaveError(null)}
                      />

                      <form id="customer-profile-edit-form" onSubmit={(e) => void handleSubmit(e)}>
                        <FormLayout>
                          <Grid columns={{ minWidth: 200, max: 2 }} gap={4}>
                            <TextInput
                              label="Full Name or Organization"
                              htmlName="name"
                              isRequired
                              isDisabled={isSuspended || saving}
                              value={name}
                              onChange={(val) => {
                                setName(val);
                                setFieldErrors((prev) => ({ ...prev, name: undefined }));
                              }}
                              status={
                                fieldErrors.name
                                  ? { type: 'error', message: fieldErrors.name }
                                  : undefined
                              }
                            />
                            <TextInput
                              label="Phone"
                              htmlName="phone"
                              type="tel"
                              isRequired
                              isDisabled={isSuspended || saving}
                              value={phone}
                              onChange={(val) => {
                                setPhone(val);
                                setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                              }}
                              status={
                                fieldErrors.phone
                                  ? { type: 'error', message: fieldErrors.phone }
                                  : undefined
                              }
                            />
                            <TextInput
                              label="Email"
                              htmlName="email"
                              type="email"
                              isOptional
                              isDisabled={isSuspended || saving}
                              value={email}
                              onChange={(val) => {
                                setEmail(val);
                                setFieldErrors((prev) => ({ ...prev, email: undefined }));
                              }}
                              status={
                                fieldErrors.email
                                  ? { type: 'error', message: fieldErrors.email }
                                  : undefined
                              }
                            />
                            <Selector
                              label="Territory City"
                              htmlName="cityCode"
                              hasSearch
                              isRequired
                              isDisabled={isSuspended || saving}
                              options={cityOptions}
                              value={cityCode}
                              onChange={(val) => {
                                setCityCode(val);
                                setFieldErrors((prev) => ({ ...prev, cityCode: undefined }));
                              }}
                              status={
                                fieldErrors.cityCode
                                  ? { type: 'error', message: fieldErrors.cityCode }
                                  : undefined
                              }
                            />
                          </Grid>

                          <TextArea
                            label="Installation Address"
                            htmlName="address"
                            rows={2}
                            maxLength={240}
                            isRequired
                            isDisabled={isSuspended || saving}
                            value={address}
                            onChange={(val) => {
                              setAddress(val);
                              setFieldErrors((prev) => ({ ...prev, address: undefined }));
                            }}
                            status={
                              fieldErrors.address
                                ? { type: 'error', message: fieldErrors.address }
                                : undefined
                            }
                          />

                          <Grid columns={{ minWidth: 150, max: 3 }} gap={3}>
                            <TextInput
                              label="Customer Type"
                              htmlName="customerType"
                              description="Managed by Nexus Retail or Admin."
                              isDisabled
                              value={profile?.customerType || '—'}
                              onChange={() => {}}
                            />
                            <TextInput
                              label="Contact Person"
                              htmlName="contactPerson"
                              placeholder="Optional"
                              isOptional
                              isDisabled={isSuspended || saving}
                              value={contactPerson}
                              onChange={(val) => {
                                setContactPerson(val);
                                setFieldErrors((prev) => ({ ...prev, contactPerson: undefined }));
                              }}
                              status={
                                fieldErrors.contactPerson
                                  ? { type: 'error', message: fieldErrors.contactPerson }
                                  : undefined
                              }
                            />
                            <TextInput
                              label="Tax ID"
                              htmlName="taxId"
                              placeholder="Optional"
                              isOptional
                              isDisabled={isSuspended || saving}
                              value={taxId}
                              onChange={(val) => {
                                setTaxId(val);
                                setFieldErrors((prev) => ({ ...prev, taxId: undefined }));
                              }}
                              status={
                                fieldErrors.taxId
                                  ? { type: 'error', message: fieldErrors.taxId }
                                  : undefined
                              }
                            />
                          </Grid>
                        </FormLayout>
                      </form>
                    </>
                  ) : (
                    <>
                      <ApiErrorBanner
                        title="Could not change password"
                        error={passwordError}
                        onDismiss={() => setPasswordError(null)}
                      />

                      <form
                        id="customer-password-edit-form"
                        onSubmit={(e) => void handleChangePasswordSubmit(e)}
                      >
                        <FormLayout>
                          <TextInput
                            label="Current Password"
                            htmlName="currentPassword"
                            type="password"
                            autoComplete="current-password"
                            isRequired
                            isDisabled={isSuspended || changingPassword}
                            value={currentPassword}
                            onChange={(val) => {
                              setCurrentPassword(val);
                              setPasswordFieldErrors((prev) => ({
                                ...prev,
                                currentPassword: undefined,
                              }));
                            }}
                            status={
                              passwordFieldErrors.currentPassword
                                ? { type: 'error', message: passwordFieldErrors.currentPassword }
                                : undefined
                            }
                          />
                          <TextInput
                            label="New Password"
                            htmlName="newPassword"
                            type="password"
                            autoComplete="new-password"
                            description="12–128 characters, different from current password."
                            isRequired
                            isDisabled={isSuspended || changingPassword}
                            value={newPassword}
                            onChange={(val) => {
                              setNewPassword(val);
                              setPasswordFieldErrors((prev) => ({
                                ...prev,
                                newPassword: undefined,
                                confirmNewPassword: undefined,
                              }));
                            }}
                            status={
                              passwordFieldErrors.newPassword
                                ? { type: 'error', message: passwordFieldErrors.newPassword }
                                : undefined
                            }
                          />
                          <TextInput
                            label="Confirm New Password"
                            htmlName="confirmNewPassword"
                            type="password"
                            autoComplete="new-password"
                            isRequired
                            isDisabled={isSuspended || changingPassword}
                            value={confirmNewPassword}
                            onChange={(val) => {
                              setConfirmNewPassword(val);
                              setPasswordFieldErrors((prev) => ({
                                ...prev,
                                confirmNewPassword: undefined,
                              }));
                            }}
                            status={
                              passwordFieldErrors.confirmNewPassword
                                ? {
                                    type: 'error',
                                    message: passwordFieldErrors.confirmNewPassword,
                                  }
                                : undefined
                            }
                          />
                        </FormLayout>
                      </form>
                    </>
                  )}
                </VStack>
              </LayoutContent>
            }
            footer={
              <LayoutFooter hasDivider>
                <HStack hAlign="end" gap={2}>
                  <Button
                    variant="ghost"
                    label="Cancel"
                    isDisabled={isDrawerBusy}
                    onClick={() => setIsEditOpen(false)}
                  />
                  {editTab === 'details' ? (
                    <Button
                      type="submit"
                      form="customer-profile-edit-form"
                      variant="primary"
                      label="Save Changes"
                      isLoading={saving}
                      isDisabled={isSuspended || saving || !profile}
                    />
                  ) : (
                    <Button
                      type="submit"
                      form="customer-password-edit-form"
                      variant="primary"
                      label="Update Password"
                      isLoading={changingPassword}
                      isDisabled={isSuspended || changingPassword || !profile}
                    />
                  )}
                </HStack>
              </LayoutFooter>
            }
          />
        </Drawer>
      </VStack>
    </Center>
  );
}
