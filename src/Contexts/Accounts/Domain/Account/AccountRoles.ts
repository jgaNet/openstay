import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidRoles } from './AccountExceptions';

/** What an account may do. One account may be both: a traveller who also lets a home. */
export enum AccountRole {
  TRAVELLER = 'traveller',
  HOST = 'host',
}

const ROLES: string[] = Object.values(AccountRole);

/** The roles of an account: a set of traveller and host, never empty, in a fixed order. */
export class AccountRoles extends ValueObject<AccountRole[]> {
  static create(raw: unknown): IResult<AccountRoles> {
    const given = Array.isArray(raw) ? (raw as unknown[]) : null;
    if (!given || given.length === 0 || !given.every(role => ROLES.includes(role as string))) {
      return Result.fail(new InvalidRoles(raw));
    }

    const chosen = new Set<unknown>(given);
    return Result.ok(new AccountRoles(Object.values(AccountRole).filter(role => chosen.has(role))));
  }

  has(role: AccountRole): boolean {
    return this.value.includes(role);
  }

  protected equalsValue(a: AccountRole[], b: AccountRole[]): boolean {
    return a.join() === b.join();
  }

  private constructor(roles: AccountRole[]) {
    super(roles);
  }
}
