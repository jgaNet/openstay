import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { IContactDetails } from '@Contexts/Booking/Domain/Booking/Ports/IContactDetails';

/**
 * Booking's ContactDetails port, answered from Accounts' read model (ADR 8): the email is the account's,
 * read when it is asked for. The translation from Accounts' words to Booking's is here and nowhere else.
 */
export class AccountsContactDetails implements IContactDetails {
  constructor(private readonly accounts: IAccountQueries) {}

  async emailOf(accountId: string): Promise<string | null> {
    return (await this.accounts.findMyAccount(accountId))?.email ?? null;
  }
}
