import type { Database } from '../database';
import { DAY_MS, dateText, dayOf } from '../dates';
import { Refusal } from '../errors';
import { MOVEMENTS } from '../payments/movements';
import { DONATION_MOVEMENTS } from '../donations/donations';
import { PaymentProvider, ProviderTransactionType, TRANSACTION_TYPES } from '../payments/provider';
import type { Currency } from '../listings/currencies';

/**
 * A movement as either side records it: its kind, what the provider was given for it (its reference), its currency, and its
 * signed amount in the currency's minor unit.
 */
export interface Movement {
  type: ProviderTransactionType;
  reference: string;
  currency: Currency;
  amount: number;
}

/**
 * A movement the two sides do not agree on. `provider` is what the provider says moved for its type and reference, `openstay` what
 * OpenStay says; either is `null` when that side has no such movement.
 */
export interface Mismatch {
  type: ProviderTransactionType;
  reference: string;
  /** The currency the two sides are compared in: movements of one currency only are paired (request 87). */
  currency: Currency;
  provider: number | null;
  openstay: number | null;
}

/** A day's reconciliation: how many pairs agree, and every mismatch. */
export interface Reconciliation {
  date: string;
  matched: number;
  mismatches: Mismatch[];
}

interface Total {
  type: ProviderTransactionType;
  reference: string;
  currency: Currency;
  amount: number;
}

/** The movements of each type, reference and currency, their amounts added up. */
function totals(movements: Movement[]): Map<string, Total> {
  const sums = new Map<string, Total>();
  for (const movement of movements) {
    const key = JSON.stringify([movement.type, movement.reference, movement.currency]);
    const sum = sums.get(key);
    if (sum === undefined) {
      sums.set(key, {
        type: movement.type,
        reference: movement.reference,
        currency: movement.currency,
        amount: movement.amount,
      });
    } else {
      sum.amount += movement.amount;
    }
  }
  return sums;
}

/**
 * Compares the provider's movements of a day with OpenStay's. Movements are paired by type, reference and currency, each side's
 * amounts for a pair added up. A pair agrees when both sides have it and the sums are equal; every other pair is a mismatch, in
 * order of type (as the provider lists them), then reference, then currency.
 */
export function compareMovements(
  provider: Movement[],
  openstay: Movement[],
): { matched: number; mismatches: Mismatch[] } {
  const providerTotals = totals(provider);
  const openstayTotals = totals(openstay);
  const keys = new Set([...providerTotals.keys(), ...openstayTotals.keys()]);
  let matched = 0;
  const mismatches: Mismatch[] = [];
  for (const key of keys) {
    const theirs = providerTotals.get(key);
    const ours = openstayTotals.get(key);
    if (theirs !== undefined && ours !== undefined && theirs.amount === ours.amount) {
      matched += 1;
      continue;
    }
    const either = (theirs ?? ours)!;
    mismatches.push({
      type: either.type,
      reference: either.reference,
      currency: either.currency,
      provider: theirs?.amount ?? null,
      openstay: ours?.amount ?? null,
    });
  }
  const order = (type: ProviderTransactionType) => TRANSACTION_TYPES.indexOf(type);
  mismatches.sort(
    (a, b) =>
      order(a.type) - order(b.type) ||
      (a.reference < b.reference ? -1 : a.reference > b.reference ? 1 : 0) ||
      (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0),
  );
  return { matched, mismatches };
}

/**
 * Reconciles a day: the provider's transactions of the day against OpenStay's own movements of it (the same movements a host's
 * statement lists, dated the same way). A day is a UTC day. The date is checked (a 400 when it is not a real day), and the
 * provider is needed (a 409 when this server has none, and a 424 when it does not answer as the API says).
 */
export class Reconciler {
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  async reconcile(date: string): Promise<Reconciliation> {
    const day = dayOf(date);
    if (day === undefined) {
      throw new Refusal(400, 'the date is YYYY-MM-DD, a real day');
    }
    if (this.provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    const theirs = await this.provider.transactions(date);
    const start = `${date}T00:00:00.000Z`;
    const end = `${dateText(day + DAY_MS)}T00:00:00.000Z`;
    const ours = (await this.database
      .prepare(
        `SELECT type, reference, currency, amount FROM (
           SELECT at, type, reference, currency, amount FROM (${MOVEMENTS})
           UNION ALL
           SELECT at, type, reference, currency, amount FROM (${DONATION_MOVEMENTS})
         ) WHERE at >= ? AND at < ?`,
      )
      .all(start, end)) as unknown as Movement[];
    return { date, ...compareMovements(theirs, ours) };
  }
}
