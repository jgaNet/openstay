import { Refusal } from '../errors';

/** The countries a listing may be in, as ISO 3166-1 alpha-2 codes in capitals (request 84). */
export const COUNTRIES = ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'JP', 'LU', 'NL', 'PT', 'US'] as const;
export type Country = (typeof COUNTRIES)[number];

/** The country a listing is in when its host names none, and the country of every listing made before countries were kept. */
export const DEFAULT_COUNTRY: Country = 'FR';

/**
 * Checks a country code: one of `COUNTRIES`, exactly as written, in capitals. Anything else, a lower-case code included, is
 * refused with a 422.
 */
export function checkCountry(input: unknown): Country {
  const country = COUNTRIES.find(code => code === input);
  if (country === undefined) {
    throw new Refusal(422, `the country is one of ${COUNTRIES.join(', ')}`);
  }
  return country;
}
