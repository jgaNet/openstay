/** A person's name as their passport gives it, as Listings reads it to name who did what in a listing's history (ADR 167). */
export interface ListingPersonName {
  firstName: string;
  lastName: string;
}

/** The names of the accounts a listing's history speaks of, answered from Accounts' read model; an account with no name is left out. */
export interface IListingPeople {
  namesOf(accountIds: string[]): Promise<Map<string, ListingPersonName>>;
}
