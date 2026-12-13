import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidPassThroughCountry } from './PassThroughCountriesExceptions';

/** The countries Port Ouvert lists, by their ISO 3166-1 alpha-2 code in capitals: the countries a listing may be in (request 84). */
export const PASS_THROUGH_COUNTRY_CODES = [
  'AT',
  'BE',
  'CH',
  'DE',
  'ES',
  'FR',
  'GB',
  'IE',
  'IT',
  'JP',
  'LU',
  'NL',
  'PT',
  'US',
] as const;

/** A country where the law may let a card fee be passed on: one of the listed codes, in capitals. Any other, or one in lower case, is refused. */
export class PassThroughCountry extends ValueObject<string> {
  private constructor(code: string) {
    super(code);
  }

  static create(raw: unknown): IResult<PassThroughCountry> {
    const code = PASS_THROUGH_COUNTRY_CODES.find(each => each === raw);
    if (!code) return Result.fail(new InvalidPassThroughCountry(raw));
    return Result.ok(new PassThroughCountry(code));
  }
}
