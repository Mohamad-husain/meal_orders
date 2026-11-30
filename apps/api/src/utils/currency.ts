export function toMinorUnits(amount: number): number {
  return Math.round(amount * 100);
}

export function toMajorUnits(minorUnits: number): number {
  return parseFloat((minorUnits / 100).toFixed(2));
}

export function formatPrice(amount: number, currency: string = 'EGP', locale: string = 'en'): string {
  try {
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
      style: 'currency',
      currency: currency
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
