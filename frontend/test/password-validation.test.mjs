import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CUSTOMER_PASSWORD_LENGTH,
  MIN_CUSTOMER_PASSWORD_LENGTH,
  validateCustomerPasswordChange,
} from '../src/utils/passwordValidation.ts';

test('validateCustomerPasswordChange rejects missing, short, overlong, identical, and mismatched passwords', () => {
  const emptyErrors = validateCustomerPasswordChange('', '', '');
  assert.ok(emptyErrors.currentPassword);
  assert.ok(emptyErrors.newPassword);
  assert.ok(emptyErrors.confirmNewPassword);

  const shortErrors = validateCustomerPasswordChange('OldPassword!12', 'Short!123', 'Short!123');
  assert.equal(shortErrors.currentPassword, undefined);
  assert.match(shortErrors.newPassword ?? '', new RegExp(String(MIN_CUSTOMER_PASSWORD_LENGTH)));
  assert.equal(shortErrors.confirmNewPassword, undefined);

  const tooLong = 'A'.repeat(MAX_CUSTOMER_PASSWORD_LENGTH + 1);
  const longErrors = validateCustomerPasswordChange('OldPassword!12', tooLong, tooLong);
  assert.match(longErrors.newPassword ?? '', new RegExp(String(MAX_CUSTOMER_PASSWORD_LENGTH)));

  const sameErrors = validateCustomerPasswordChange(
    'SamePassword!12',
    'SamePassword!12',
    'SamePassword!12',
  );
  assert.match(sameErrors.newPassword ?? '', /differ/i);

  const mismatchErrors = validateCustomerPasswordChange(
    'OldPassword!12',
    'NewStrongPass!99',
    'DifferentPass!99',
  );
  assert.equal(mismatchErrors.newPassword, undefined);
  assert.match(mismatchErrors.confirmNewPassword ?? '', /match/i);

  const blankNewErrors = validateCustomerPasswordChange(
    'OldPassword!12',
    '            ',
    '            ',
  );
  assert.ok(blankNewErrors.newPassword);

  const blankCurrentErrors = validateCustomerPasswordChange(
    '            ',
    'NewStrongPass!99',
    'NewStrongPass!99',
  );
  assert.ok(blankCurrentErrors.currentPassword);

  const tooLongCurrent = 'C'.repeat(MAX_CUSTOMER_PASSWORD_LENGTH + 1);
  const longCurrentErrors = validateCustomerPasswordChange(
    tooLongCurrent,
    'NewStrongPass!99',
    'NewStrongPass!99',
  );
  assert.match(longCurrentErrors.currentPassword ?? '', new RegExp(String(MAX_CUSTOMER_PASSWORD_LENGTH)));

  const minMinusOne = 'A'.repeat(MIN_CUSTOMER_PASSWORD_LENGTH - 1);
  const minBoundaryErrors = validateCustomerPasswordChange(
    'OldPassword!12',
    minMinusOne,
    minMinusOne,
  );
  assert.equal(minMinusOne.length, 11);
  assert.match(minBoundaryErrors.newPassword ?? '', new RegExp(String(MIN_CUSTOMER_PASSWORD_LENGTH)));
});

test('validateCustomerPasswordChange accepts valid 12..128 character passwords that match and differ from current', () => {
  const minValid = 'Abcd1234!@#$';
  assert.equal(minValid.length, MIN_CUSTOMER_PASSWORD_LENGTH);
  assert.deepEqual(validateCustomerPasswordChange('TempPass!12345', minValid, minValid), {});

  const maxValid = 'X'.repeat(MAX_CUSTOMER_PASSWORD_LENGTH);
  assert.deepEqual(validateCustomerPasswordChange('TempPass!12345', maxValid, maxValid), {});
});
