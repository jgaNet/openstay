import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';

/**
 * A domain service: signing up spans the accounts, since an email already used by one, whatever
 * its case, is refused. The account itself is created and validated by `Account.register()`.
 */
export class AccountRegistration {
  constructor(private readonly accounts: IAccountRepository) {}

  async register(input: Parameters<typeof Account.register>[0]): Promise<IResult<Account>> {
    const email = Email.create(input.email);
    if (email.isFailure()) return email;
    if (await this.accounts.findByEmail(email.data)) return Result.fail(new EmailAlreadyUsed(email.data.value));

    return Account.register(input);
  }
}
