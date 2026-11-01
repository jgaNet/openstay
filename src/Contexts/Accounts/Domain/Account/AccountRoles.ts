import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { NoRole, UnknownRole } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

export type AccountRole = 'traveller' | 'host';
export const ACCOUNT_ROLES: readonly AccountRole[] = ['traveller', 'host'];

/** The roles of an account: a set of traveller and host, never empty. Given twice, a role counts once. */
export class AccountRoles extends ValueObject<readonly AccountRole[]> {
  private constructor(roles: readonly AccountRole[]) {
    super(roles);
  }

  static create(raw: readonly unknown[]): IResult<AccountRoles> {
    if (raw.length === 0) return Result.fail(new NoRole());
    const unknown = raw.find(role => !ACCOUNT_ROLES.includes(role as AccountRole));
    if (unknown !== undefined) return Result.fail(new UnknownRole(unknown));

    return Result.ok(new AccountRoles(ACCOUNT_ROLES.filter(role => raw.includes(role))));
  }

  has(role: AccountRole): boolean {
    return this.value.includes(role);
  }

  protected equalsValue(a: readonly AccountRole[], b: readonly AccountRole[]): boolean {
    return a.length === b.length && a.every(role => b.includes(role));
  }
}
