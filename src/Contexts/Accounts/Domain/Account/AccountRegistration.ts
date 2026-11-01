import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';

/**
 * The registration of a new account: an email is used by one account only, whatever its case.
 * The check is a fact about the collection of accounts, so it is a domain service and not a
 * behaviour of one aggregate.
 */
export class AccountRegistration {
  constructor(private readonly accounts: IAccountRepository) {}

  async register({
    email,
    passwordHash,
    roles,
  }: {
    email: Email;
    passwordHash: string;
    roles: AccountRoles;
  }): Promise<IResult<Account>> {
    if (await this.accounts.findByEmail(email)) {
      return Result.fail(new EmailAlreadyUsed({ email: email.value }));
    }
    return Result.ok(Account.create({ email, passwordHash, roles }));
  }
}
