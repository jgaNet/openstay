/**
 * Amounts, scores and sizes as the person's language writes them: what a view of the assistant shows (ADR 232) and what any
 * component may use, given the locale, with nothing of the site's (window.Akoste) behind it.
 */

/** An amount in the minor unit of its currency, in that currency (12 000 → 120,00 €). */
export function money(minor: number, currency = 'EUR', locale = 'fr'): string {
  try {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
    return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch {
    return `${minor} ${currency}`;
  }
}

/** A score, one decimal, as the person's language writes it (4,8 in French). */
export const score = (value: number, locale = 'fr'): string =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);

/** A size in bytes, in the person's units (Ko in French, KB in English). */
export function bytes(size: number, locale = 'fr'): string {
  const units = locale.startsWith('en') ? ['B', 'KB', 'MB'] : ['o', 'Ko', 'Mo'];
  let value = size;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: unit ? 1 : 0 }).format(value)} ${units[unit]}`;
}
