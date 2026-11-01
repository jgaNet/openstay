import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { NoRoleGiven, UnknownRole } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

/** The roles an account may have. An account is a traveller's, a host's, or both. */
export enum AccountRole {
  TRAVELLER = 'traveller',
  HOST = 'host',
}

/**
 * The set of roles of one account: one or both of traveller and host, never none, never another
 * word. Kept in the order the roles are declared, so two sets with the same roles are equal.
 */
export class AccountRoles extends ValueObject<AccountRole[]> {
  private constructor(roles: AccountRole[]) {
    super(roles);
  }

  static create(raw: string[]): IResult<AccountRoles> {
    if (raw.length === 0) return Result.fail(new NoRoleGiven());

    const known: string[] = Object.values(AccountRole);
    const unknown = raw.find(role => !known.includes(role));
    if (unknown !== undefined) return Result.fail(new UnknownRole({ role: unknown }));

    return Result.ok(new AccountRoles(Object.values(AccountRole).filter(role => raw.includes(role))));
  }

  has(role: AccountRole): boolean {
    return this.value.includes(role);
  }

  protected equalsValue(a: AccountRole[], b: AccountRole[]): boolean {
    return a.length === b.length && a.every((role, index) => role === b[index]);
  }
}
