import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidOrganisationName } from './OrganisationExceptions';

/** The name of an organisation, as its owner gave it: 1 to 100 characters once trimmed. Built through `create()`, which refuses the rest. */
export class OrganisationName extends ValueObject<string> {
  static readonly MAX_LENGTH = 100;

  private constructor(name: string) {
    super(name);
  }

  static create(raw: unknown): IResult<OrganisationName> {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!name || [...name].length > OrganisationName.MAX_LENGTH) {
      return Result.fail(new InvalidOrganisationName(raw));
    }
    return Result.ok(new OrganisationName(name));
  }
}
