import { IAccountContacts } from '@Contexts/Accounts/Domain/Account/Ports/IAccountContacts';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';

/**
 * Answers Booking's ContactDetails port from Accounts' read model: the email an account signed up with. The adapter sits in
 * Booking's Infrastructure, so no Accounts handler is reached (docs/adr/0005-quotes-and-the-tourist-tax.md).
 */
export class AccountsContactDetails implements IContactDetails {
  constructor(private readonly accounts: IAccountContacts) {}

  emailOf(accountId: string): Promise<string | undefined> {
    return this.accounts.emailOf(accountId);
  }
}
