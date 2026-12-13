import { IResult, Result } from '@Architecture/Domain';
import { RATE_SCALE, ExchangeRateTable, rateOf } from '@SharedKernel/Domain/ExchangeRate';
import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { InvalidHostsReportYear } from '@Contexts/Payments/Domain/HostsReport/HostsReportExceptions';

/** The country of a listing whose host never set one (request 84). */
export const DEFAULT_COUNTRY = 'FR';

/** The bookings a host needs in the year to be reportable (feature 94). */
export const REPORTABLE_BOOKINGS = 30;

/** The euros a host needs in the year to be reportable, in euro cents: 2,000 euros (feature 94). */
export const REPORTABLE_EURO_CENTS = 200_000;

/**
 * A year the yearly report is asked for, written YYYY (feature 94). Its days run from the first of January up to the last of December,
 * both included, as text, the way Port Ouvert keeps its days.
 */
export class ReportYear {
  private constructor(
    readonly key: string,
    readonly from: string,
    readonly to: string,
  ) {}

  static create(raw: unknown): IResult<ReportYear> {
    if (typeof raw !== 'string' || !/^\d{4}$/.test(raw)) return Result.fail(new InvalidHostsReportYear(raw));
    return Result.ok(new ReportYear(raw, `${raw}-01-01`, `${raw}-12-31`));
  }
}

/** A stay that checks in during the year, as Booking states it: its listing, its host, its currency and its nights (ADR 93). */
export interface StayNightsLine {
  bookingId: string;
  listingId: string;
  hostId: string;
  currency: string;
  checkIn: string;
  nights: number;
}

/** A payment the provider made, with what was refunded of it and the provider's fee, in the booking's currency's minor unit. */
export interface PaidPaymentLine {
  bookingId: string;
  amount: number;
  fee: number;
  /** What was refunded of it, the refunds that succeeded only. */
  refunded: number;
}

/** One row of the report: a host, a country and a currency (feature 94). Amounts are in the currency's minor unit (ADR 86). */
export interface HostsReportRow {
  hostId: string;
  country: string;
  currency: string;
  bookings: number;
  nights: number;
  paid: number;
  fees: number;
  reportable: boolean;
}

/** How many minor units of the currency make one euro cent's worth, to write an amount in euro cents: yen have no minor unit smaller. */
const EURO_CENTS_PER_MINOR_UNIT: Record<CurrencyCode, number> = { CHF: 1, EUR: 1, GBP: 1, JPY: 100 };

/**
 * The yearly report on hosts (feature 94): a booking counts when its check-in falls in the year, its payment was made through the provider,
 * whatever became of it since, and it was not refunded in full. Declared or unpaid payments count nothing. The rows are one per host, country
 * and currency, in the order of host, country and currency. A host is reportable when its rows add up to 30 bookings or more, or to 2,000
 * euros or more of what was paid, converted at the rates; a currency with no rate counts nothing towards the euros.
 */
export function hostsReportOf(input: {
  stays: StayNightsLine[];
  payments: PaidPaymentLine[];
  /** The country of each listing, or null for a listing with none; a listing missing here is in the default country. */
  countries: Map<string, string | null>;
  rates: ExchangeRateTable;
}): HostsReportRow[] {
  const paid = new Map(input.payments.map(payment => [payment.bookingId, payment]));
  const rows = new Map<string, HostsReportRow>();

  for (const stay of input.stays) {
    const payment = paid.get(stay.bookingId);
    if (!payment || payment.refunded >= payment.amount) continue;

    const country = input.countries.get(stay.listingId) ?? DEFAULT_COUNTRY;
    const key = `${stay.hostId}\u0000${country}\u0000${stay.currency}`;
    const row = rows.get(key) ?? {
      hostId: stay.hostId,
      country,
      currency: stay.currency,
      bookings: 0,
      nights: 0,
      paid: 0,
      fees: 0,
      reportable: false,
    };
    row.bookings += 1;
    row.nights += stay.nights;
    row.paid += payment.amount - payment.refunded;
    row.fees += payment.fee;
    rows.set(key, row);
  }

  const bookingsOf = new Map<string, number>();
  const euroCentsOf = new Map<string, number>();
  for (const row of rows.values()) {
    bookingsOf.set(row.hostId, (bookingsOf.get(row.hostId) ?? 0) + row.bookings);
    const euroCents = euroCentsOfPaid(row.paid, row.currency, input.rates);
    if (euroCents !== null) euroCentsOf.set(row.hostId, (euroCentsOf.get(row.hostId) ?? 0) + euroCents);
  }
  for (const row of rows.values()) {
    row.reportable =
      (bookingsOf.get(row.hostId) ?? 0) >= REPORTABLE_BOOKINGS ||
      (euroCentsOf.get(row.hostId) ?? 0) >= REPORTABLE_EURO_CENTS;
  }

  return [...rows.values()].sort(
    (a, b) => compare(a.hostId, b.hostId) || compare(a.country, b.country) || compare(a.currency, b.currency),
  );
}

/** What an amount in a currency is in euro cents, at the rate the table states; null when the currency has no rate (ADR 87). */
function euroCentsOfPaid(amount: number, currency: string, rates: ExchangeRateTable): number | null {
  if (!isCurrency(currency)) return null;
  const rate = rateOf(rates, currency);
  if (rate === undefined) return null;
  return (amount * EURO_CENTS_PER_MINOR_UNIT[currency] * RATE_SCALE) / rate;
}

function isCurrency(code: string): code is CurrencyCode {
  return code === 'CHF' || code === 'EUR' || code === 'GBP' || code === 'JPY';
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
