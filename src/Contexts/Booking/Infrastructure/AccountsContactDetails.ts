import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';

/**
 * Answers Booking's ContactDetails port from Accounts' read model: the account's view carries its email. Booking owns
 * the question; Accounts owns the email, and this is the only place it is read here (ADR 10).
 */
export class AccountsContactDetails implements IContactDetails {
  constructor(private readonly accounts: IAccountQueries) {}

  async emailOf(accountId: string): Promise<string | null> {
    const account = await this.accounts.findView(accountId);
    return account?.email ?? null;
  }
}
