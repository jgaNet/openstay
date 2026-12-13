import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ExchangeRateTable, rateInMillionths } from '@SharedKernel/Domain/ExchangeRate';

import { RatesSetEvent } from './ExchangeRatesEvents';
import { InvalidRate, RateForAnotherCurrency, RatesBaseNotEuro } from './ExchangeRatesExceptions';

/** The currencies whose rate an administrator sets: every currency Port Ouvert prices in but the euro, which is the base. */
const RATED_CURRENCIES = ['CHF', 'GBP', 'JPY'] as const;

/** What an administrator decides about the exchange rates: the base, which is the euro, and the rates given. */
export interface ExchangeRatesDecision {
  base: unknown;
  rates: Record<string, unknown>;
  adminId: string;
  at: string;
}

export interface ExchangeRatesSnapshot {
  id: string;
  version: number;
  rates: ExchangeRateTable;
}

/**
 * The exchange rates Port Ouvert shows indicative prices with (feature 88, ADR 87): how much of GBP, CHF and JPY one euro buys. There is one
 * set, none until an administrator sets it; setting it replaces every rate, and a currency left out has no rate. The base is always the
 * euro, a rate is a number above 0 with at most six decimals, and anything else is refused as a failed Result. Setting them records
 * RatesSet.
 */
export class ExchangeRates extends AggregateRoot {
  #rates: ExchangeRateTable;

  private constructor(id: Id, version: number, rates: ExchangeRateTable) {
    super(id, version);
    this.#rates = rates;
  }

  /** Sets the rates when none were ever set, and records that they were. */
  static establish(decision: ExchangeRatesDecision): IResult<ExchangeRates> {
    const table = ExchangeRates.#check(decision.base, decision.rates);
    if (table.isFailure()) return Result.fail(table.error);

    const rates = new ExchangeRates(Id.generate(), 0, table.data);
    rates.record(RatesSetEvent.set({ rates: table.data, adminId: decision.adminId, at: decision.at }));
    return Result.ok(rates);
  }

  /** Rebuilds the rates from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ExchangeRatesSnapshot): ExchangeRates {
    return new ExchangeRates(new Id(snapshot.id), snapshot.version, { ...snapshot.rates });
  }

  /** Replaces every rate with the ones an administrator set, and records that they were set. */
  revise(decision: ExchangeRatesDecision): IResult<ExchangeRates> {
    const table = ExchangeRates.#check(decision.base, decision.rates);
    if (table.isFailure()) return Result.fail(table.error);

    this.#rates = table.data;
    this.record(RatesSetEvent.set({ rates: table.data, adminId: decision.adminId, at: decision.at }));
    return Result.ok(this);
  }

  get rates(): ExchangeRateTable {
    return { ...this.#rates };
  }

  toSnapshot(): ExchangeRatesSnapshot {
    return { id: this._id.value, version: this.version, rates: { ...this.#rates } };
  }

  /** The base is the euro; a rate is given for GBP, CHF or JPY only, as a number above 0 with at most six decimals, in millionths. */
  static #check(base: unknown, rates: Record<string, unknown>): IResult<ExchangeRateTable> {
    if (base !== 'EUR') return Result.fail(new RatesBaseNotEuro());

    for (const currency of Object.keys(rates)) {
      if (rates[currency] === undefined) continue;
      if (!(RATED_CURRENCIES as readonly string[]).includes(currency)) {
        return Result.fail(new RateForAnotherCurrency(currency));
      }
    }

    const table: ExchangeRateTable = {};
    for (const currency of RATED_CURRENCIES) {
      const value = rates[currency];
      if (value === undefined) continue;
      const micro = typeof value === 'number' ? rateInMillionths(value) : null;
      if (micro === null) return Result.fail(new InvalidRate(currency));
      table[currency] = micro;
    }
    return Result.ok(table);
  }
}
