export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) && normalized.length <= 254;
}

export function normalizePhone(phone: string): string {
  return phone.trim().replace(/[\s\-().]/g, '').replace(/^00/, '+');
}

export function isValidPhone(phone: string): boolean {
  const normalized = normalizePhone(phone);
  return /^[+]?\d{7,15}$/.test(normalized);
}

export const CUSTOMER_PASSWORD_MIN_LENGTH = 6;
export const CUSTOMER_PASSWORD_MAX_LENGTH = 128;

export function isValidCustomerPassword(password: unknown): password is string {
  return (
    typeof password === 'string' &&
    password.length >= CUSTOMER_PASSWORD_MIN_LENGTH &&
    password.length <= CUSTOMER_PASSWORD_MAX_LENGTH
  );
}
