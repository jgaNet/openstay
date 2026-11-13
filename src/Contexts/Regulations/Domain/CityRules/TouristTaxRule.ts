import { IResult, Result } from '@Architecture/Domain';

import { InvalidTouristTaxRule } from './CityRulesExceptions';
import { CityTouristTaxRule } from './ReadModels';

/**
 * A city's tourist tax rule as an administrator sends it: the kind, and the amounts that kind takes. The transport checks its shape
 * only; whether the values are allowed is the rule's to decide, in `parseTouristTaxRule` (API-BODY-SHAPE, feature 91).
 */
export interface TouristTaxInput {
  kind: unknown;
  amount?: unknown;
  percent?: unknown;
  capPerGuestNight?: unknown;
  childrenUnder?: unknown;
}

/** A whole number of at least `min`, and at most `max` when one is given. */
function isWhole(value: unknown, min: number, max: number = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * The rule a city's tourist tax is, from what an administrator sent: `per-guest-night` with an `amount` of 0 or more per guest and night,
 * or `percent` with a whole `percent` of 1 to 10 of each night's price, capped at `capPerGuestNight` (0 or more). Either kind may name
 * `childrenUnder`, 1 to 18; without it, or with `null`, nobody is exempt. Anything else is refused.
 */
export function parseTouristTaxRule(raw: TouristTaxInput): IResult<CityTouristTaxRule> {
  const childrenUnder = raw.childrenUnder ?? null;
  if (childrenUnder !== null && !isWhole(childrenUnder, 1, 18)) return Result.fail(new InvalidTouristTaxRule());

  if (raw.kind === 'per-guest-night' && isWhole(raw.amount, 0)) {
    const rule: CityTouristTaxRule = { kind: 'per-guest-night', amount: raw.amount, childrenUnder };
    return Result.ok(rule);
  }
  if (raw.kind === 'percent' && isWhole(raw.percent, 1, 10) && isWhole(raw.capPerGuestNight, 0)) {
    const rule: CityTouristTaxRule = {
      kind: 'percent',
      percent: raw.percent,
      capPerGuestNight: raw.capPerGuestNight,
      childrenUnder,
    };
    return Result.ok(rule);
  }
  return Result.fail(new InvalidTouristTaxRule());
}
