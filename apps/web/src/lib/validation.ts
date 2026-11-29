import { TranslationSchema } from '../i18n/types';

export interface FormErrors {
  email?: string;
  password?: string;
}

export interface RegisterFormValues {
  fullName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export interface RegisterFormErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateLoginForm(
  values: { email: string; password: string },
  t: TranslationSchema
): FormErrors {
  const errors: FormErrors = {};

  const trimmedEmail = values.email.trim();
  if (!trimmedEmail) {
    errors.email = t.validation.emailRequired;
  } else if (!EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = t.validation.emailInvalid;
  }

  if (!values.password) {
    errors.password = t.validation.passwordRequired;
  } else if (values.password.length < 6) {
    errors.password = t.validation.passwordMinLength;
  }

  return errors;
}

export function validateRegisterForm(
  values: RegisterFormValues,
  t: TranslationSchema
): RegisterFormErrors {
  const errors: RegisterFormErrors = {};

  const trimmedName = values.fullName.trim();
  if (!trimmedName) {
    errors.fullName = t.validation.fullNameRequired;
  } else if (trimmedName.length < 2) {
    errors.fullName = t.validation.fullNameMinLength;
  }

  const trimmedEmail = values.email.trim();
  if (!trimmedEmail) {
    errors.email = t.validation.emailRequired;
  } else if (!EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = t.validation.emailInvalid;
  }

  if (!values.password) {
    errors.password = t.validation.passwordRequired;
  } else if (values.password.length < 6) {
    errors.password = t.validation.passwordMinLength;
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = t.validation.confirmPasswordRequired;
  } else if (values.password !== values.confirmPassword) {
    errors.confirmPassword = t.validation.passwordMismatch;
  }

  return errors;
}
