import { Email } from '@SharedKernel/Domain';

import { AccountCredentials, AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountReadModels';

/** The accounts as read models, for the screens and for signing in. Never an aggregate. */
export interface IAccountQueries {
  findView(id: string): Promise<AccountView | null>;
  findCredentials(email: Email): Promise<AccountCredentials | null>;
}
