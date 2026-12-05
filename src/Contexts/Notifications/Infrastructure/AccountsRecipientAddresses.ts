import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IRecipientAddresses } from '@Contexts/Notifications/Application/Ports/IRecipientAddresses';

/** Answers Notifications' IRecipientAddresses from Accounts' read model: the account's current email, or none. */
export class AccountsRecipientAddresses implements IRecipientAddresses {
  constructor(private readonly accounts: IAccountQueries) {}

  async addressOf(accountId: string): Promise<string | null> {
    const account = await this.accounts.findView(accountId);
    return account?.email ? account.email : null;
  }
}
