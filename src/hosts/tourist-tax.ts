import type { Problem } from '../listings/listing-description';
import type { QuoteLine } from '../quotes/quote';

/** A month written `YYYY-MM`: four digits, a dash, then a month from 01 to 12. */
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Reads the month a request names, as `YYYY-MM`. A value that is not text is a 400; text that is not a real month is a 422.
 */
export function describeMonth(value: unknown): string | Problem {
  if (typeof value !== 'string') {
    return { status: 400, error: 'month must be a month written YYYY-MM' };
  }
  if (!MONTH_PATTERN.test(value)) {
    return { status: 422, error: 'month must be a real month written YYYY-MM' };
  }
  return value;
}

/** The tourist tax of a stay, in cents: its quote's lines that are `external`, the ones that are not the host's or the platform's. */
export function touristTaxOf(lines: readonly QuoteLine[]): number {
  return lines.filter(line => line.for === 'external').reduce((sum, line) => sum + line.amount, 0);
}

/**
 * A stay whose tourist tax was paid through the provider: its city, its quote lines, and what the provider has refunded of
 * it so far, in cents.
 */
export interface PaidStay {
  readonly city: string;
  readonly lines: readonly QuoteLine[];
  readonly refunded: number;
}

/** What was collected of the tourist tax in one city, in cents. */
export interface CollectedTax {
  readonly city: string;
  readonly collected: number;
}

/** The key that makes two spellings of a city one city: as the database folds case for a city search. */
const cityKey = (city: string): string => city.normalize('NFC').toLowerCase();

/**
 * What the paid stays collected in tourist tax, per city, in cents: cities in code-unit order, only those with something
 * collected. A city's spellings that differ in case are one city, named by the lowest of them. A refund takes the tax
 * first: what is refunded of a stay comes off its tax before anything else, so a traveller who cancels gets the tax back in
 * full, as the cancellation says, and a stay's tax that was refunded is not collected.
 */
export function collectedByCity(stays: readonly PaidStay[]): CollectedTax[] {
  const totals = new Map<string, CollectedTax>();
  for (const stay of stays) {
    const key = cityKey(stay.city);
    const found = totals.get(key);
    const city = found === undefined || stay.city < found.city ? stay.city : found.city;
    const collected = (found?.collected ?? 0) + Math.max(0, touristTaxOf(stay.lines) - stay.refunded);
    totals.set(key, { city, collected });
  }
  return [...totals.values()]
    .filter(total => total.collected > 0)
    .sort((a, b) => (a.city < b.city ? -1 : a.city > b.city ? 1 : 0));
}
