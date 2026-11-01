import { AccountRole } from '@Contexts/Accounts/Domain/AccountRoles';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Ports/IAccountRoles';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';

/** Travellers, answered from Accounts' roles: an account is a traveller when it has the traveller role (ADR 6). */
export class AccountsTravellers implements ITravellers {
  constructor(private accountRoles: IAccountRoles) {}

  async isTraveller(accountId: string): Promise<boolean> {
    const roles = await this.accountRoles.rolesOf(accountId);
    return roles?.includes(AccountRole.TRAVELLER) ?? false;
  }
}
