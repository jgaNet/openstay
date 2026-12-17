import { IListingPeople, ListingPersonName } from '@Contexts/Listings/Application/Ports/IListingPeople';
import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';

/** Answers Listings' IListingPeople from Accounts' passports: the name each account gave (ADR 167). Accounts owns them. */
export class PeopleOfListings implements IListingPeople {
  constructor(private readonly passports: IPassportQueries) {}

  async namesOf(accountIds: string[]): Promise<Map<string, ListingPersonName>> {
    const names = new Map<string, ListingPersonName>();
    for (const accountId of new Set(accountIds)) {
      const passport = await this.passports.findByAccount(accountId);
      if (passport && (passport.firstName || passport.lastName)) {
        names.set(accountId, { firstName: passport.firstName, lastName: passport.lastName });
      }
    }
    return names;
  }
}
