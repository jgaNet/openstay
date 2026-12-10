import { PASS_THROUGH_COUNTRY_CODES, PassThroughCountry } from './PassThroughCountry';
import { InvalidPassThroughCountry } from './PassThroughCountriesExceptions';

describe('PassThroughCountry (request 84)', () => {
  it('takes every listed code, in capitals', () => {
    for (const code of PASS_THROUGH_COUNTRY_CODES) expect(PassThroughCountry.create(code).data?.value).toBe(code);
  });

  it('refuses a code in lower case, one not listed, and anything that is not a code', () => {
    for (const raw of ['fr', 'XX', 'FRA', '', 42, null, undefined]) {
      expect(PassThroughCountry.create(raw).error).toBeInstanceOf(InvalidPassThroughCountry);
    }
  });
});
