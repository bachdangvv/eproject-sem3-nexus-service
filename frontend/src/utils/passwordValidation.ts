/**
 * Pure validation helper for Customer Portal self-service password changes.
 */
export interface PasswordChangeFieldErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmNewPassword?: string;
}

export const MIN_CUSTOMER_PASSWORD_LENGTH = 12;
export const MAX_CUSTOMER_PASSWORD_LENGTH = 128;

export function validateCustomerPasswordChange(
  currentPassword: string,
  newPassword: string,
  confirmNewPassword: string,
): PasswordChangeFieldErrors {
  const errors: PasswordChangeFieldErrors = {};

  if (!currentPassword || currentPassword.trim().length === 0) {
    errors.currentPassword = 'Current password is required.';
  } else if (currentPassword.length > MAX_CUSTOMER_PASSWORD_LENGTH) {
    errors.currentPassword = `Current password must be ${MAX_CUSTOMER_PASSWORD_LENGTH} characters or fewer.`;
  }

  if (!newPassword || newPassword.trim().length === 0) {
    errors.newPassword = 'New password is required.';
  } else if (newPassword.length < MIN_CUSTOMER_PASSWORD_LENGTH) {
    errors.newPassword = `New password must be at least ${MIN_CUSTOMER_PASSWORD_LENGTH} characters.`;
  } else if (newPassword.length > MAX_CUSTOMER_PASSWORD_LENGTH) {
    errors.newPassword = `New password must be ${MAX_CUSTOMER_PASSWORD_LENGTH} characters or fewer.`;
  } else if (currentPassword && newPassword === currentPassword) {
    errors.newPassword = 'New password must differ from your current password.';
  }

  if (!confirmNewPassword) {
    errors.confirmNewPassword = 'Confirm your new password.';
  } else if (confirmNewPassword !== newPassword) {
    errors.confirmNewPassword = 'Password confirmation does not match.';
  }

  return errors;
}
