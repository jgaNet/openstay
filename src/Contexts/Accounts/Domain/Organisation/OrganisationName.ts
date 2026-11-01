import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidOrganisationName } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';

/** The name of an organisation: 1 to 100 characters that are not only spaces, kept without its surrounding spaces. */
export class OrganisationName extends ValueObject<string> {
  static readonly MAX_LENGTH = 100;

  private constructor(name: string) {
    super(name);
  }

  static create(raw: string): IResult<OrganisationName> {
    const name = raw.trim();
    if (name.length === 0 || Array.from(name).length > OrganisationName.MAX_LENGTH) {
      return Result.fail(new InvalidOrganisationName());
    }
    return Result.ok(new OrganisationName(name));
  }

  get text(): string {
    return this.value;
  }
}
