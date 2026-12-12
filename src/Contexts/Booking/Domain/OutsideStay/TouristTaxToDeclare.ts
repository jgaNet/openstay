import { TouristTaxToDeclare } from './OutsideStayReadModels';
import { OutsideChannel } from './OutsideChannel';

/**
 * A city's tourist tax rule as Booking reads it, in its own words (the outside-stays storm), from the day it starts (YYYY-MM-DD):
 * `per-guest-night` is `amount` in the minor unit per guest and night; `percent` is `percent` of each night's price per guest, at most
 * `capPerGuestNight` per guest and night.
 */
export type TouristTaxRate =
  | { kind: 'per-guest-night'; amount: number; from: string }
  | { kind: 'percent'; percent: number; capPerGuestNight: number; from: string };

/** A stay taken elsewhere as the tax to declare is worked out for it. */
export interface TaxedOutsideStay {
  city: string;
  /** The listing's currency, in which the city's rate is read. */
  currency: string;
  channel: OutsideChannel | null;
  guests: number | null;
  /** What the host said the stay was let for, and in which currency; null when not said. */
  amount: number | null;
  amountCurrency: string | null;
  /** Its nights, each YYYY-MM-DD, in date order. */
  nights: string[];
}

/** The rule in force on a day: the one with the latest start on or before it, or null when none starts that early. */
export function rateOn(rates: TouristTaxRate[], day: string): TouristTaxRate | null {
  let found: TouristTaxRate | null = null;
  for (const rate of rates) if (rate.from <= day && (found === null || rate.from > found.from)) found = rate;
  return found;
}

/**
 * The tax of one night of a stay taken elsewhere at the city's rate (the outside-stays storm): its guests, one when the host has not said,
 * nobody exempt since the host says no ages. `per-guest-night` is the guests times the amount; `percent` is the night's price (the stay's
 * amount spread over its nights, rounded down, when it is in the listing's currency, and nothing otherwise) divided by the guests, times the
 * percent, rounded down and at most the cap, times the guests. A night no rule covers owes nothing here.
 */
export function taxOfOutsideNight(rate: TouristTaxRate | null, stay: TaxedOutsideStay): number {
  if (rate === null) return 0;
  const guests = stay.guests ?? 1;
  if (rate.kind === 'per-guest-night') return guests * rate.amount;

  const price =
    stay.amount !== null && stay.amountCurrency === stay.currency ? Math.floor(stay.amount / stay.nights.length) : 0;
  const perGuest = Math.min(Math.floor((price * rate.percent) / (guests * 100)), rate.capPerGuestNight);
  return perGuest * guests;
}

/**
 * The tourist tax a host has to declare, per city and month of a year (the outside-stays storm): the nights in that year of the stays whose
 * channel does not collect it, each in the month it falls in, with the amount at the city's rate on each night. `collects` says whether the
 * host's channel collects it; `ratesOf` answers each city's rules. Ordered by city, then month, then currency.
 */
export function touristTaxToDeclare(
  stays: TaxedOutsideStay[],
  year: string,
  collects: (channel: OutsideChannel | null) => boolean,
  ratesOf: (city: string) => TouristTaxRate[],
): TouristTaxToDeclare[] {
  const lines = new Map<string, TouristTaxToDeclare>();
  for (const stay of stays) {
    if (collects(stay.channel)) continue;
    const rates = ratesOf(stay.city);
    for (const night of stay.nights) {
      if (night.slice(0, 4) !== year) continue;
      const month = night.slice(0, 7);
      const key = JSON.stringify([stay.city, month, stay.currency]);
      const line = lines.get(key) ?? {
        city: stay.city,
        month,
        nights: 0,
        guestNights: 0,
        currency: stay.currency,
        amount: 0,
      };
      line.nights += 1;
      line.guestNights += stay.guests ?? 1;
      line.amount += taxOfOutsideNight(rateOn(rates, night), stay);
      lines.set(key, line);
    }
  }
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...lines.values()].sort(
    (a, b) => order(a.city, b.city) || order(a.month, b.month) || order(a.currency, b.currency),
  );
}
