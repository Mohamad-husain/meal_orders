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
