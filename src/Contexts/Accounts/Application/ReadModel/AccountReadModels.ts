import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';

/** An account as its owner reads it. */
export interface AccountView {
  id: string;
  email: string;
  roles: AccountRole[];
}

/** What signing in needs to know about an account: who it is, and the hash to check a password against. */
export interface AccountCredentials {
  id: string;
  passwordHash: string;
}
