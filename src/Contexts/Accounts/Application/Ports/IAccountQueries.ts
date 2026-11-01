import { AccountCredentials } from '@Contexts/Accounts/Application/ReadModel/AccountCredentials';
import { AccountReadModel } from '@Contexts/Accounts/Application/ReadModel/AccountReadModel';

/** The accounts as the read side shows them: what a screen or a sign-in needs, never an aggregate. */
export interface IAccountQueries {
  findById(id: string): Promise<AccountReadModel | null>;
  findCredentialsByEmail(email: string): Promise<AccountCredentials | null>;
}
