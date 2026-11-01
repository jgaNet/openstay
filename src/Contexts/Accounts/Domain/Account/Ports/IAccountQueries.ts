import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';

/** What the account's owner reads of it. */
export interface MyAccount {
  id: string;
  email: string;
  roles: AccountRole[];
}

export interface IAccountQueries {
  /** The account as its owner reads it, or null when no account has this id. */
  findMyAccount(id: string): Promise<MyAccount | null>;
}
