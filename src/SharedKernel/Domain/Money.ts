import { ValueObject } from '@Architecture/Domain/ValueObject';
import { IResult, Result } from '@Architecture/Domain/Result';
import { Exception } from '@Architecture/Domain/Exception';

/** The currencies Port Ouvert prices in, by their ISO 4217 code, in alphabetical order. */
export const CURRENCY_CODES = ['CHF', 'EUR', 'GBP', 'JPY'] as const;

export type CurrencyCode = (typeof CURRENCY_CODES)[number];

/** The currency of everything made before currencies, and of every request that names none. */
export const DEFAULT_CURRENCY: CurrencyCode = 'EUR';

/**
 * A currency Port Ouvert prices in: one of `CHF`, `EUR`, `GBP`, `JPY`, in capitals; any other is refused. Every amount is an
 * integer in the currency's minor unit — cents, pence, centimes, and yen for `JPY`, which has none smaller (ADR 86).
 */
export class Currency extends ValueObject<{ code: CurrencyCode }> {
  private constructor(code: CurrencyCode) {
    super({ code });
  }

  static create(raw: unknown): IResult<Currency> {
    const code = CURRENCY_CODES.find(each => each === raw);
    if (!code) return Result.fail(new InvalidCurrency(raw));
    return Result.ok(new Currency(code));
  }

  /** The euro: the currency of a listing until its host sets another, and of everything made before currencies. */
  static default(): Currency {
    return new Currency(DEFAULT_CURRENCY);
  }

  get code(): CurrencyCode {
    return this.value.code;
  }

  protected equalsValue(a: { code: CurrencyCode }, b: { code: CurrencyCode }): boolean {
    return a.code === b.code;
  }
}

/**
 * An amount of money: an integer in the minor unit of its currency, never a fraction of it (ADR 86). Two amounts in different
 * currencies are never added nor compared: `plus` refuses it, as a programming error.
 */
export class Money extends ValueObject<{ amount: number; currency: CurrencyCode }> {
  private constructor(amount: number, currency: CurrencyCode) {
    super({ amount, currency });
  }

  static of(amount: number, currency: Currency | CurrencyCode = DEFAULT_CURRENCY): Money {
    if (!Number.isInteger(amount)) throw new Error(`An amount of money is an integer in a minor unit, not ${amount}`);
    return new Money(amount, typeof currency === 'string' ? currency : currency.code);
  }

  get amount(): number {
    return this.value.amount;
  }

  get currency(): CurrencyCode {
    return this.value.currency;
  }

  plus(other: Money): Money {
    if (other.currency !== this.currency) {
      throw new Error(`Money in ${this.currency} and in ${other.currency} are never added`);
    }
    return new Money(this.amount + other.amount, this.currency);
  }

  protected equalsValue(
    a: { amount: number; currency: CurrencyCode },
    b: { amount: number; currency: CurrencyCode },
  ): boolean {
    return a.amount === b.amount && a.currency === b.currency;
  }
}

export class InvalidCurrency extends Exception {
  constructor(currency: unknown) {
    super({
      service: 'unknown',
      type: 'InvalidCurrency',
      message: 'The currency is one of CHF, EUR, GBP or JPY, in capitals',
      context: { currency },
    });
  }
}
