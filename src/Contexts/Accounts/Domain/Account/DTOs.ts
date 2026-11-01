import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';

/** What the repository stores of an account, and rebuilds it from. */
export interface AccountSnapshot {
  id: string;
  email: string;
  passwordHash: string;
  roles: AccountRole[];
  registeredAt: string;
  version: number;
}
