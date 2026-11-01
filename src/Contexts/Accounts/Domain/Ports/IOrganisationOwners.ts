/**
 * Who owns an organisation, as another context asks it: the one fact about organisations Listings needs, to decide a move
 * into one (ADR 27). Accounts owns it; the asking context translates the answer through a port it owns.
 */
export interface IOrganisationOwners {
  /** The id of the account that owns the organisation, or null when no organisation has this id. */
  ownerOf(organisationId: string): Promise<string | null>;
}
