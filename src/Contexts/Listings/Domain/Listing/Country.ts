import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidCountry } from './ListingExceptions';

/** The countries a listing may be in, by their ISO 3166-1 alpha-2 code, in capitals. */
export const COUNTRY_CODES = [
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

export type CountryCode = (typeof COUNTRY_CODES)[number];

export interface CountryDetails {
  code: CountryCode;
}

/**
 * The country a listing is in: one of the codes Port Ouvert lists, in capitals. Any other code, or one in lower case, is refused.
 * A listing made without a country, and every listing made before countries, is in France.
 */
export class Country extends ValueObject<CountryDetails> {
  static create(raw: unknown): IResult<Country> {
    const code = COUNTRY_CODES.find(each => each === raw);
    if (!code) return Result.fail(new InvalidCountry(raw));
    return Result.ok(new Country({ code }));
  }

  /** The default: France, the country of every listing until its host says otherwise. */
  static unset(): Country {
    return new Country({ code: 'FR' });
  }

  get code(): CountryCode {
    return this.value.code;
  }

  protected equalsValue(a: CountryDetails, b: CountryDetails): boolean {
    return a.code === b.code;
  }

  private constructor(details: CountryDetails) {
    super(details);
  }
}
