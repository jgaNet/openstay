import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { Currency } from '@SharedKernel/Domain/Money';

import { BUDGET_BASES, JourneyBudgetInput, JourneyBudgetValue } from './DTOs';
import { InvalidJourneyBudget } from './JourneyExceptions';

/**
 * The budget, in the person's words (ADR 195): an amount above zero in the minor unit of a currency Akoste prices in, what it bounds
 * — a night or the whole stay — only once the person said which, and whether the fees are included, when said. It is a constraint
 * shown beside a price, never a refusal; and until its basis is known no price is compared with it.
 */
export class JourneyBudget extends ValueObject<JourneyBudgetValue> {
  private constructor(value: JourneyBudgetValue) {
    super(value);
  }

  static create(input: JourneyBudgetInput): IResult<JourneyBudget> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      return Result.fail(new InvalidJourneyBudget('its amount is a whole number of the minor unit, above zero'));
    }
    const currency = Currency.create(input.currency);
    if (currency.isFailure()) return currency;
    const basis = input.basis ?? null;
    const known = BUDGET_BASES.find(each => each === basis);
    if (basis !== null && !known) {
      return Result.fail(new InvalidJourneyBudget('what it bounds is a night or the stay'));
    }
    const feesIncluded = input.feesIncluded ?? null;
    if (feesIncluded !== null && typeof feesIncluded !== 'boolean') {
      return Result.fail(new InvalidJourneyBudget('whether the fees are included is yes or no'));
    }
    return Result.ok(
      new JourneyBudget({ amount: input.amount, currency: currency.data.code, basis: known ?? null, feesIncluded }),
    );
  }

  protected equalsValue(a: JourneyBudgetValue, b: JourneyBudgetValue): boolean {
    return (
      a.amount === b.amount && a.currency === b.currency && a.basis === b.basis && a.feesIncluded === b.feesIncluded
    );
  }
}
