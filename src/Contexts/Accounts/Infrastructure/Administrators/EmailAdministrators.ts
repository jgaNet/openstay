import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';
import { IAccountAdministrators } from '@Contexts/Accounts/Domain/Account/Ports/IAccountAdministrators';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Account/Ports/IAccountContacts';

/**
 * Answers who is an administrator from the account's email and ADMIN_EMAILS. The list is read when it is asked, so a server
 * started without it starts, and no account is an administrator until it is set.
 */
export class EmailAdministrators implements IAccountAdministrators {
  constructor(
    private readonly contacts: IAccountContacts,
    private readonly list: () => string | undefined,
  ) {}

  async isAdministrator(accountId: string): Promise<boolean> {
    const email = await this.contacts.emailOf(accountId);
    if (!email) return false;
    return Administrators.fromList(this.list()).includes(email);
  }
}
