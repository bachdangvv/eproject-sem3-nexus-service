/**
 * Compact staff account profile view and self-service display name / password editor (/profile).
 */
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token, type TokenColor } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { ApiErrorBanner, StatusLabel } from '../../components/StatusViews';
import { useAuth } from '../../context/AuthContext';
import { changeStaffPassword, getStaffProfile, updateStaffProfile } from '../../services/authApi';
import { ApiError, type StaffProfileView, type UserRole } from '../../types/nexus';
import {
  validateCustomerPasswordChange,
  type PasswordChangeFieldErrors,
} from '../../utils/passwordValidation';

function getRoleTokenColor(role: UserRole): TokenColor {
  switch (role) {
    case 'Admin':
      return 'purple';
    case 'TechLead':
      return 'teal';
    default:
      return 'blue';
  }
}

function getRoleDepartmentLabel(role: UserRole): string {
  switch (role) {
    case 'Admin':
      return 'Admin Operations';
    case 'Retail':
      return 'Retail Outlet';
    case 'Technical':
      return 'Technical Department';
    case 'TechLead':
      return 'Tech Lead';
    case 'Billing':
      return 'Billing Department';
    default:
      return role;
  }
}

function extractApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function StaffProfileSection(): JSX.Element {
  const { refreshSession } = useAuth();
  const toast = useToast();

  const [profile, setProfile] = useState<StaffProfileView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editTab, setEditTab] = useState<'details' | 'password'>('details');

  const [displayName, setDisplayName] = useState('');
  const [displayNameError, setDisplayNameError] = useState<string | undefined>(undefined);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<PasswordChangeFieldErrors>({});
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const isMountedRef = useRef(true);
  const changingPasswordRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getStaffProfile()
      .then((data) => {
        if (cancelled || !isMountedRef.current) return;
        setProfile(data);
        setDisplayName(data.displayName);
      })
      .catch((err) => {
        if (cancelled || !isMountedRef.current) return;
        setLoadError(extractApiError(err, 'Failed to load staff profile.'));
      })
      .finally(() => {
        if (!cancelled && isMountedRef.current) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openEditDrawer = (initialTab: 'details' | 'password' = 'details') => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setDisplayNameError(undefined);
    setSaveError(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordFieldErrors({});
    setPasswordError(null);
    setEditTab(initialTab);
    setIsEditOpen(true);
  };

  const handleSaveDetails = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile || saving) return;
    const trimmed = displayName.trim();
    if (!trimmed) {
      setDisplayNameError('Display name is required.');
      return;
    }
    if (trimmed.length > 100) {
      setDisplayNameError('Display name must be 100 characters or fewer.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    setDisplayNameError(undefined);
    try {
      const updated = await updateStaffProfile(trimmed);
      if (!isMountedRef.current) return;
      setProfile(updated);
      setDisplayName(updated.displayName);
      await refreshSession().catch(() => {});
      if (!isMountedRef.current) return;
      setIsEditOpen(false);
      toast({ body: 'Profile updated successfully.' });
    } catch (err) {
      if (!isMountedRef.current) return;
      setSaveError(extractApiError(err, 'Could not update profile.'));
    } finally {
      if (isMountedRef.current) {
        setSaving(false);
      }
    }
  };

  const handleChangePassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile || changingPasswordRef.current || changingPassword) return;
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
      await changeStaffPassword({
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
      setPasswordError(extractApiError(err, 'Could not update password.'));
    } finally {
      changingPasswordRef.current = false;
      if (isMountedRef.current) {
        setChangingPassword(false);
      }
    }
  };

  const isDrawerBusy = saving || changingPassword;

  if (loading && !profile) {
    return (
      <Center axis="horizontal" width="100%">
        <Card padding={6} width="100%" maxWidth={720}>
          <Center padding={6}>
            <VStack gap={3} hAlign="center">
              <Spinner size="lg" label="Loading account profile..." />
              <Text type="supporting">Loading account details...</Text>
            </VStack>
          </Center>
        </Card>
      </Center>
    );
  }

  const assignedOutlet =
    profile?.retailShopName
      ? `${profile.retailShopCode ? `${profile.retailShopCode} — ` : ''}${profile.retailShopName}${profile.retailShopCityCode ? ` (City ${profile.retailShopCityCode})` : ''}`
      : null;

  return (
    <Center axis="horizontal" width="100%">
      <VStack gap={4} width="100%" maxWidth={720}>
        <ApiErrorBanner
          title="Failed to load profile"
          error={loadError}
          onDismiss={() => setLoadError(null)}
        />

        {profile && (
          <Card padding={5}>
            <VStack gap={4}>
              <HStack hAlign="between" vAlign="start" wrap="wrap" gap={3}>
                <VStack gap={1.5}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Heading level={1}>{profile.displayName}</Heading>
                    <Token
                      size="sm"
                      color={getRoleTokenColor(profile.role)}
                      label={profile.role}
                    />
                  </HStack>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Code>{profile.username}</Code>
                    <StatusLabel
                      variant={profile.active ? 'success' : 'error'}
                      label={profile.active ? 'Account Active' : 'Deactivated'}
                    />
                  </HStack>
                </VStack>

                <Button
                  size="sm"
                  variant="primary"
                  label="Edit Profile"
                  onClick={() => openEditDrawer('details')}
                />
              </HStack>

              <Divider />

              <MetadataList columns={2}>
                <MetadataListItem label="Username">
                  <Code>{profile.username}</Code>
                </MetadataListItem>
                <MetadataListItem label="Department">
                  {getRoleDepartmentLabel(profile.role)}
                </MetadataListItem>
                <MetadataListItem label="Account Status">
                  <StatusLabel
                    variant={profile.active ? 'success' : 'error'}
                    label={profile.active ? 'Active' : 'Deactivated'}
                  />
                </MetadataListItem>
                {assignedOutlet && (
                  <MetadataListItem label="Assigned Retail Outlet">
                    {assignedOutlet}
                  </MetadataListItem>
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
          width={500}
          purpose="form"
          label="Edit Profile"
        >
          <Layout
            header={
              <DrawerHeader
                title="Edit Profile"
                subtitle={
                  editTab === 'details'
                    ? 'Update the display name shown across Nexus workspaces.'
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

                      <form
                        id="staff-profile-edit-form"
                        onSubmit={(e) => void handleSaveDetails(e)}
                      >
                        <FormLayout>
                          <TextInput
                            label="Display Name"
                            htmlName="displayName"
                            isRequired
                            isDisabled={saving}
                            value={displayName}
                            onChange={(val) => {
                              setDisplayName(val);
                              setDisplayNameError(undefined);
                            }}
                            status={
                              displayNameError
                                ? { type: 'error', message: displayNameError }
                                : undefined
                            }
                          />
                          <TextInput
                            label="Username"
                            htmlName="username"
                            description="Managed by Admin."
                            isDisabled
                            value={profile?.username || ''}
                            onChange={() => {}}
                          />
                          <TextInput
                            label="Role"
                            htmlName="role"
                            description="Managed by Admin."
                            isDisabled
                            value={profile ? getRoleDepartmentLabel(profile.role) : ''}
                            onChange={() => {}}
                          />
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
                        id="staff-password-edit-form"
                        onSubmit={(e) => void handleChangePassword(e)}
                      >
                        <FormLayout>
                          <TextInput
                            label="Current Password"
                            htmlName="currentPassword"
                            type="password"
                            autoComplete="current-password"
                            isRequired
                            isDisabled={changingPassword}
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
                            isDisabled={changingPassword}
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
                            isDisabled={changingPassword}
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
                      form="staff-profile-edit-form"
                      variant="primary"
                      label="Save Changes"
                      isLoading={saving}
                      isDisabled={saving || !profile}
                    />
                  ) : (
                    <Button
                      type="submit"
                      form="staff-password-edit-form"
                      variant="primary"
                      label="Update Password"
                      isLoading={changingPassword}
                      isDisabled={changingPassword || !profile}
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
