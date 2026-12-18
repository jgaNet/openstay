import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';

/**
 * Answers Trips' `ITripMembers` from Accounts' passports (ADR 179): a member is shown by their first name and the initial of their last,
 * as a host reads a traveller's (ADR 145); one with no passport name, by nothing.
 */
export class AccountsTripMembers implements ITripMembers {
  constructor(private readonly passports: IPassportQueries) {}

  async namesOf(accountIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const accountId of accountIds) {
      const passport = await this.passports.findByAccount(accountId);
      const first = passport?.firstName.trim();
      if (!passport || !first) continue;
      const initial = [...passport.lastName.trim()][0];
      names.set(accountId, initial ? `${first} ${initial.toUpperCase()}.` : first);
    }
    return names;
  }
}
