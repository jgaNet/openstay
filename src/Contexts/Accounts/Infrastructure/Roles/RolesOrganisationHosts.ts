import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRoles';
import { IOrganisationHosts } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationHosts';

/** Answers the organisation's host check from the accounts' roles: an account is a host when its roles include the host role. */
export class RolesOrganisationHosts implements IOrganisationHosts {
  constructor(private readonly roles: IAccountRoles) {}

  async isHost(accountId: string): Promise<boolean> {
    const roles = await this.roles.rolesOf(accountId);
    return roles?.includes(AccountRole.HOST) ?? false;
  }
}
