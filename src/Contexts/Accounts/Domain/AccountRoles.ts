import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { NoRoleGiven, UnknownAccountRole } from '@Contexts/Accounts/Domain/AccountExceptions';

/** What an account may do: a traveller books stays, a host lets places. An account has one or both. */
export enum AccountRole {
  TRAVELLER = 'traveller',
  HOST = 'host',
}

export function isAccountRole(value: string): value is AccountRole {
  return Object.values(AccountRole).includes(value as AccountRole);
}

/** The roles of one account: a non-empty set of the roles that exist, kept in a stable order. */
export class AccountRoles extends ValueObject<AccountRole[]> {
  static create(raw: string[]): IResult<AccountRoles> {
    if (raw.length === 0) return Result.fail(new NoRoleGiven());

    const unknown = raw.find(role => !isAccountRole(role));
    if (unknown !== undefined) return Result.fail(new UnknownAccountRole({ role: unknown }));

    const roles = [...new Set(raw as AccountRole[])].sort();
    return Result.ok(new AccountRoles(roles));
  }

  private constructor(roles: AccountRole[]) {
    super(roles);
  }

  get values(): AccountRole[] {
    return this.value;
  }

  protected equalsValue(a: AccountRole[], b: AccountRole[]): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
  }
}
