import { Email } from '@SharedKernel/Domain';

import { AccountCredentials, AccountView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';

/**
 * The accounts as read models, for the screens, for signing in, and for the other contexts that ask
 * Accounts a fact about an account (Listings asks whether one is a host). Never an aggregate.
 * It lives in the Domain because another context's Infrastructure may read a Domain, not an Application (ADR 3).
 */
export interface IAccountQueries {
  findView(id: string): Promise<AccountView | null>;
  /** The account with this email, or null when none has it: how a member is brought in by its email. */
  findViewByEmail(email: Email): Promise<AccountView | null>;
  findCredentials(email: Email): Promise<AccountCredentials | null>;
  /** Whether the account is one of OpenStay's administrators: Accounts decides it, from ADMIN_EMAILS (ADR 41). */
  isAdministrator(id: string): Promise<boolean>;
}
