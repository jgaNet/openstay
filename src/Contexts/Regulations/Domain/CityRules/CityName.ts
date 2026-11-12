import { ValueObject } from '@Architecture/Domain/ValueObject';
import { IResult, Result } from '@Architecture/Domain/Result';

import { InvalidCity } from './CityRulesExceptions';

/**
 * A city, named as search names it: trimmed and in lower case, whatever case the route or the listing gave it (request 3, feature 79).
 * A city with no name is refused; a rule keeps the name in the form `normalise` gives.
 */
export class CityName extends ValueObject<string> {
  private constructor(name: string) {
    super(name);
  }

  static normalise(raw: string): string {
    return String(raw ?? '')
      .trim()
      .toLowerCase();
  }

  static create(raw: string): IResult<CityName> {
    const name = CityName.normalise(raw);
    if (name === '') return Result.fail(new InvalidCity());
    return Result.ok(new CityName(name));
  }
}
