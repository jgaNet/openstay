import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOpenAccounts } from '@Contexts/Booking/Application/Ports/IOpenAccounts';

/**
 * The lock a booking and the closing of an account both take for that account (ADR 224, I12): a stay booked while one of its accounts
 * closes waits for the closing and then reads it closed, or is made first, and the closing, which waits for it, finds it as a stay to come.
 */
export function openAccountLock(accountId: string): string {
  return `account-open:${accountId}`;
}

/**
 * Answers Booking's open accounts from Accounts' read model: an account's view is there while it is open, and gone once it is closed,
 * its email cleared (ADR 52). Within a transaction each account is read under its lock (ADR 217), taken in one order.
 */
export class AccountsOpenAccounts implements IOpenAccounts {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly accounts: IAccountQueries,
  ) {}

  async areOpen(accountIds: string[]): Promise<boolean> {
    await this.database.lock(...accountIds.map(openAccountLock));
    for (const id of new Set(accountIds)) {
      if (!(await this.accounts.findView(id))) return false;
    }
    return true;
  }
}
