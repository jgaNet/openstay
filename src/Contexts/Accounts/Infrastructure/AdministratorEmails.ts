import { IAccountContacts } from '@Contexts/Accounts/Domain/Ports/IAccountContacts';
import { IAccountAdministrators } from '@Contexts/Accounts/Domain/Ports/IAccountAdministrators';

/**
 * Administrators, decided from a comma-separated list of emails (ADMIN_EMAILS, ADR 41). The list is read each time it is asked, so a
 * change of configuration applies to the next question; emails are compared without regard to case, and surrounding spaces are ignored.
 */
export class AdministratorEmails implements IAccountAdministrators {
  constructor(
    private contacts: IAccountContacts,
    private emails: () => string,
  ) {}

  async isAdministrator(accountId: string): Promise<boolean> {
    const email = await this.contacts.emailOf(accountId);
    if (email === null) return false;
    const administrators = this.emails()
      .split(',')
      .map(listed => listed.trim().toLowerCase())
      .filter(Boolean);
    return administrators.includes(email.trim().toLowerCase());
  }
}
