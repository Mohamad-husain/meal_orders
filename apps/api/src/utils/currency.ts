const CURRENCY_DECIMALS: Record<string, number> = {
  KWD: 3,
  BHD: 3,
  OMR: 3,
  JOD: 3,
  TND: 3,
  EGP: 2,
  ILS: 2,
  USD: 2,
  EUR: 2
};

export const LEGACY_DEFAULT_CURRENCY = 'EGP';

export function resolveCurrencyCode(currency?: string | null, fallback: string = LEGACY_DEFAULT_CURRENCY): string {
  const raw = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  return raw || fallback;
}

export function getCurrencyDecimals(currency?: string | null): number {
  const code = resolveCurrencyCode(currency, 'KWD');
  return CURRENCY_DECIMALS[code] ?? 2;
}

export function getMinorUnitFactor(currency?: string | null): number {
  return 10 ** getCurrencyDecimals(currency);
}

/**
 * Converts a major currency amount to integer minor units (e.g. 1.250 KWD -> 1250 fils,
 * 12.50 EGP -> 1250 piastres) while avoiding IEEE-754 float drift on `.005` / `.99`.
 */
export function toMinorUnits(amount: number, currency: string = 'KWD'): number {
  const factor = getMinorUnitFactor(currency);
  return Math.round(Number((amount * factor).toFixed(6)));
}

export function toMajorUnits(minorUnits: number, currency: string = 'KWD'): number {
  const decimals = getCurrencyDecimals(currency);
  const factor = 10 ** decimals;
  return parseFloat((minorUnits / factor).toFixed(decimals));
}

export function formatPrice(amount: number, currency: string = 'KWD', locale: string = 'en'): string {
  const code = resolveCurrencyCode(currency, 'KWD');
  const decimals = getCurrencyDecimals(code);
  if (code === 'KWD') {
    return `${amount.toFixed(decimals)} KD`;
  }
  try {
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG' : 'en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(amount);
  } catch {
    return `${amount.toFixed(decimals)} ${code}`;
  }
}
