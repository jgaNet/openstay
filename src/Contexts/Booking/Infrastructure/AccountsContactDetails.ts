import { IAccountContacts } from '@Contexts/Accounts/Domain/Ports/IAccountContacts';
import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';

/** Contact details, answered from Accounts' contact read port: an account's email (ADR 10). */
export class AccountsContactDetails implements IContactDetails {
  constructor(private accountContacts: IAccountContacts) {}

  async emailOf(accountId: string): Promise<string | null> {
    return this.accountContacts.emailOf(accountId);
  }
}
