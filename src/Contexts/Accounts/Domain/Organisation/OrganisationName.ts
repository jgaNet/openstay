import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { OrganisationNameInvalid } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';

/** The longest name an organisation takes, in characters. */
export const MAX_ORGANISATION_NAME_LENGTH = 100;

/**
 * The name of an organisation, valid by construction: 1 to 100 characters once its surrounding spaces are trimmed, so a
 * name made only of spaces is refused.
 */
export class OrganisationName extends ValueObject<string> {
  private constructor(name: string) {
    super(name);
  }

  /** Checks a name the host sent, or a stored one, and makes the value object if it is allowed. */
  static from(raw: string): IResult<OrganisationName> {
    const name = raw.trim();
    const length = Array.from(name).length;
    if (length < 1 || length > MAX_ORGANISATION_NAME_LENGTH) {
      return Result.fail(new OrganisationNameInvalid({ length }));
    }
    return Result.ok(new OrganisationName(name));
  }
}
