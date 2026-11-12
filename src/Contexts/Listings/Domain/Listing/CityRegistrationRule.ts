import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { RegistrationPattern } from '@SharedKernel/Domain';

import { InvalidCityRegistrationRule } from './ListingExceptions';

export interface CityRegistrationRuleDetails {
  required: boolean;
  pattern: RegistrationPattern | null;
}

/**
 * The registration rule of a city, as Regulations answers it: whether a listing there needs a number, and the format the number must
 * match. The format is the shared vocabulary's (`RegistrationPattern`), so its reading lives once. A rule that needs a number and has
 * no format this context can read is refused: it is a rule it cannot apply.
 */
export class CityRegistrationRule extends ValueObject<CityRegistrationRuleDetails> {
  static create(raw: { required: unknown; pattern: unknown }): IResult<CityRegistrationRule> {
    if (typeof raw.required !== 'boolean') return Result.fail(new InvalidCityRegistrationRule(raw));
    if (!raw.required) return Result.ok(CityRegistrationRule.unset());
    if (typeof raw.pattern !== 'string') return Result.fail(new InvalidCityRegistrationRule(raw));

    const pattern = RegistrationPattern.create(raw.pattern);
    if (pattern.isFailure()) return Result.fail(new InvalidCityRegistrationRule(raw));
    return Result.ok(new CityRegistrationRule({ required: true, pattern: pattern.data }));
  }

  /** A city with no rule: no number is required. */
  static unset(): CityRegistrationRule {
    return new CityRegistrationRule({ required: false, pattern: null });
  }

  /** Whether a listing with this number (or none) may be published under the rule. */
  accepts(number: string | null): boolean {
    if (!this.value.required) return true;
    if (number === null || this.value.pattern === null) return false;
    return this.value.pattern.matches(number);
  }

  protected equalsValue(a: CityRegistrationRuleDetails, b: CityRegistrationRuleDetails): boolean {
    return a.required === b.required && a.pattern?.text === b.pattern?.text;
  }
}
